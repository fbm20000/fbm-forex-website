import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CampaignCategory } from '../../src/types/trading.js';
import { buildFormattedCampaignAlert } from '../../src/utils/scheduleMath.js';
import {
  buildFormattedRecapAlert,
  buildFormattedTradeAlert,
  buildVipPublicTeaserAlert,
  type TradeAlertOutcomeHint,
} from '../../src/utils/telegramPreview.js';
import type { VerifiedFirebaseUser } from './auth.js';
import { OWNER_EMAIL } from './auth.js';
import {
  canApproveVipJoinRequest,
  beginVipMembershipRevocation,
  consumeTelegramLinkChallenge,
  getVerifiedVipMember,
  getVipMemberForJoinRequest,
  isReusableVipJoinRequestLink,
  markVipWelcomeSent,
  saveVipMembershipRevocationOutcome,
  saveVipJoinRequestLink,
  getTelegramTradeOriginalMessageRefs,
  saveTelegramTradeOriginalMessageRefs,
  TelegramAccountLinkError,
  TelegramLinkTokenError,
} from './firebaseAdmin.js';
import type { VerifiedVipMember } from './firebaseAdmin.js';
import {
  revokeVipMembership,
  type TelegramApiResult,
  type VipRevocationResult,
  type VipRevocationTelegramClient,
} from './vipRevocation.js';
import { buildVipJoinRequestInviteParams } from './vipApproval.js';
import {
  renderOutcomeCardPngBuffer,
  renderSignalCardPngBuffer,
  resolveStaticTradeAsset,
} from './cards.js';
import { getCloudinaryCredentials } from './cloudinary.js';
import {
  buildPublicWebPushEvent,
  sendPublicWebPush,
} from './webPush.js';
import {
  cleanStr,
  escapeHtml,
  isValidPublicHttpsUrl,
  resolvePublicSiteUrl,
} from './http.js';
import { getTelegramLinkTokenFromStart } from './telegramLinkToken.js';
import {
  canSafelyRetryTelegramTradeUpdate,
  encodeTelegramTradeOriginalMessageRef,
  parseTelegramTradeOriginalMessageRef,
  sendTelegramTradeUpdateReply,
  telegramReplyFields,
  type TelegramTradeDeliveryResult,
} from './telegramTradeReplies.js';

export interface TelegramSingleChatStats {
  memberCount: number | null;
  title?: string;
  username?: string;
  numericChatId?: string;
  error?: string;
}

export interface TelegramStatsSnapshot {
  fetchedAt: number;
  free: TelegramSingleChatStats;
  vip: TelegramSingleChatStats;
}

const TELEGRAM_STATS_CACHE_TTL_MS = 45_000;
let telegramStatsCache: TelegramStatsSnapshot | null = null;
let freeNumericChatId: string | null =
  process.env.TELEGRAM_CHAT_ID?.trim() &&
  /^-?\d+$/.test(process.env.TELEGRAM_CHAT_ID.trim())
    ? process.env.TELEGRAM_CHAT_ID.trim()
    : null;
let vipNumericChatId: string | null =
  process.env.TELEGRAM_VIP_CHAT_ID?.trim() &&
  /^-?\d+$/.test(process.env.TELEGRAM_VIP_CHAT_ID.trim())
    ? process.env.TELEGRAM_VIP_CHAT_ID.trim()
    : null;

interface TelegramStoredReaction {
  totalCount: number;
  byEmoji: Record<string, number>;
  userReactions?: Record<string, string[]>;
  updatedAt: number;
}

export interface TelegramReactionUpdatePayload {
  update_id?: number;
  message_reaction_count?: {
    chat?: { id?: number | string };
    message_id?: number;
    reactions?: Array<{
      type?: { type?: string; emoji?: string; custom_emoji_id?: string };
      total_count?: number;
    }>;
  };
  message_reaction?: {
    chat?: { id?: number | string };
    message_id?: number;
    user?: { id?: number | string };
    actor_chat?: { id?: number | string };
    new_reaction?: Array<{ type?: string; emoji?: string; custom_emoji_id?: string }>;
  };
}

const TELEGRAM_REACTIONS_CACHE_PATH = path.join(
  os.tmpdir(),
  'fbm_tg_reactions_cache.json'
);
const telegramReactionsStore = new Map<string, TelegramStoredReaction>();
try {
  if (fs.existsSync(TELEGRAM_REACTIONS_CACHE_PATH)) {
    const parsed = JSON.parse(
      fs.readFileSync(TELEGRAM_REACTIONS_CACHE_PATH, 'utf8')
    ) as Record<string, TelegramStoredReaction>;
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (v && typeof v.totalCount === 'number' && v.byEmoji) {
          telegramReactionsStore.set(k, v);
        }
      }
    }
  }
} catch {
  // Ignore non-fatal cache load error
}

const persistTelegramReactionsCache = () => {
  try {
    const obj: Record<string, TelegramStoredReaction> = {};
    for (const [k, v] of telegramReactionsStore.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(TELEGRAM_REACTIONS_CACHE_PATH, JSON.stringify(obj), 'utf8');
  } catch {
    // Ignore non-fatal cache write error
  }
};

let telegramReactionUpdateOffset = 0;
let telegramReactionLastPolledAt = 0;
let telegramReactionPollError: string | null = null;
let telegramReactionMode: 'polling' | 'webhook' | 'unconfigured' | 'conflict' =
  process.env.TELEGRAM_BOT_TOKEN?.trim() ? 'polling' : 'unconfigured';
let telegramReactionWebhookCheckedAt = 0;
let telegramReactionWebhookActive = false;
let telegramReactionPollInFlight: Promise<void> | null = null;
let cachedBotUsername: string | null = null;
let cachedBotUsernameAt = 0;

async function resolveTelegramBotUsername(tgToken: string): Promise<string | null> {
  if (!tgToken) return null;
  if (cachedBotUsername && Date.now() - cachedBotUsernameAt < 3_600_000) {
    return cachedBotUsername;
  }
  try {
    const resp = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(tgToken)}/getMe`,
      { signal: AbortSignal.timeout(4000) }
    );
    if (!resp.ok) return cachedBotUsername;
    const json = (await resp.json()) as {
      ok?: boolean;
      result?: { username?: string };
    };
    const uname = json.result?.username?.trim().replace(/^@+/, '');
    if (json.ok && uname) {
      cachedBotUsername = uname;
      cachedBotUsernameAt = Date.now();
    }
  } catch {
    // Non-fatal
  }
  return cachedBotUsername;
}

const reactionTypeLabel = (
  rt: { type?: string; emoji?: string; custom_emoji_id?: string } | undefined
): string => {
  if (!rt) return '👍';
  if (rt.type === 'emoji' && typeof rt.emoji === 'string' && rt.emoji) {
    return rt.emoji;
  }
  if (rt.type === 'paid') return '⭐';
  return '✨';
};

function isAllowedConfiguredChat(chatIdStr: string): boolean {
  const tgChatId = process.env.TELEGRAM_CHAT_ID?.trim() || '';
  const tgVipChatId = process.env.TELEGRAM_VIP_CHAT_ID?.trim() || '';
  const known = [freeNumericChatId, vipNumericChatId, tgChatId, tgVipChatId].filter(
    (v): v is string => Boolean(v)
  );
  if (known.length === 0) return false;
  return known.includes(chatIdStr);
}

export function applyTelegramReactionUpdate(
  update: TelegramReactionUpdatePayload,
  enforceConfiguredChat = false
): void {
  let changed = false;
  const countEv = update.message_reaction_count;
  if (
    countEv &&
    countEv.chat?.id !== undefined &&
    typeof countEv.message_id === 'number' &&
    Number.isFinite(countEv.message_id) &&
    countEv.message_id > 0
  ) {
    const chatStr = String(countEv.chat.id);
    if (!enforceConfiguredChat || isAllowedConfiguredChat(chatStr)) {
      const key = `${chatStr}:${Math.trunc(countEv.message_id)}`;
      const byEmoji: Record<string, number> = {};
      let totalCount = 0;
      const list = Array.isArray(countEv.reactions) ? countEv.reactions : [];
      for (const item of list) {
        const count =
          typeof item?.total_count === 'number' && item.total_count > 0
            ? Math.trunc(item.total_count)
            : 0;
        if (count <= 0) continue;
        const emoji = reactionTypeLabel(item.type);
        byEmoji[emoji] = (byEmoji[emoji] ?? 0) + count;
        totalCount += count;
      }
      const prev = telegramReactionsStore.get(key);
      telegramReactionsStore.set(key, {
        totalCount,
        byEmoji,
        userReactions: prev?.userReactions,
        updatedAt: Date.now(),
      });
      changed = true;
    }
  }

  const userEv = update.message_reaction;
  if (
    userEv &&
    userEv.chat?.id !== undefined &&
    typeof userEv.message_id === 'number' &&
    Number.isFinite(userEv.message_id) &&
    userEv.message_id > 0
  ) {
    const chatStr = String(userEv.chat.id);
    if (!enforceConfiguredChat || isAllowedConfiguredChat(chatStr)) {
      const key = `${chatStr}:${Math.trunc(userEv.message_id)}`;
      const actorId =
        userEv.actor_chat?.id !== undefined
          ? `chat:${String(userEv.actor_chat.id)}`
          : userEv.user?.id !== undefined
          ? `user:${String(userEv.user.id)}`
          : 'anon';
      const existing = telegramReactionsStore.get(key) ?? {
        totalCount: 0,
        byEmoji: {},
        userReactions: {},
        updatedAt: Date.now(),
      };
      const userMap: Record<string, string[]> = { ...(existing.userReactions ?? {}) };
      const emojis = (Array.isArray(userEv.new_reaction) ? userEv.new_reaction : []).map(
        (r) => reactionTypeLabel(r)
      );
      if (emojis.length > 0) {
        userMap[actorId] = emojis;
      } else {
        delete userMap[actorId];
      }
      const byEmoji: Record<string, number> = {};
      let totalCount = 0;
      for (const arr of Object.values(userMap)) {
        for (const em of arr) {
          byEmoji[em] = (byEmoji[em] ?? 0) + 1;
          totalCount += 1;
        }
      }
      telegramReactionsStore.set(key, {
        totalCount,
        byEmoji,
        userReactions: userMap,
        updatedAt: Date.now(),
      });
      changed = true;
    }
  }
  if (changed) {
    persistTelegramReactionsCache();
  }
}

async function fetchSingleTelegramChatStats(
  tgToken: string,
  chatId: string
): Promise<TelegramSingleChatStats> {
  if (!tgToken || !chatId) {
    return { memberCount: null };
  }
  const base = `https://api.telegram.org/bot${encodeURIComponent(tgToken)}`;
  const encodedChat = encodeURIComponent(chatId);
  try {
    const [countRes, chatRes] = await Promise.all([
      fetch(`${base}/getChatMemberCount?chat_id=${encodedChat}`, {
        signal: AbortSignal.timeout(4500),
      }),
      fetch(`${base}/getChat?chat_id=${encodedChat}`, {
        signal: AbortSignal.timeout(4500),
      }),
    ]);
    let memberCount: number | null = null;
    let error: string | undefined;
    if (countRes.ok) {
      const countJson = (await countRes.json()) as {
        ok?: boolean;
        result?: number;
        description?: string;
      };
      if (countJson.ok && typeof countJson.result === 'number') {
        memberCount = countJson.result;
      } else if (countJson.description) {
        error = String(countJson.description).slice(0, 140);
      }
    } else {
      try {
        const errJson = (await countRes.json()) as { description?: string };
        error = String(
          errJson.description || `Telegram HTTP ${countRes.status}`
        ).slice(0, 140);
      } catch {
        error = `Telegram HTTP ${countRes.status}`;
      }
    }

    let title: string | undefined;
    let username: string | undefined;
    let numericChatId: string | undefined;
    if (chatRes.ok) {
      const chatJson = (await chatRes.json()) as {
        ok?: boolean;
        result?: { id?: number | string; title?: string; username?: string };
      };
      if (chatJson.ok && chatJson.result) {
        if (chatJson.result.id !== undefined) {
          numericChatId = String(chatJson.result.id);
        }
        if (typeof chatJson.result.title === 'string' && chatJson.result.title.trim()) {
          title = chatJson.result.title.trim().slice(0, 80);
        }
        if (
          typeof chatJson.result.username === 'string' &&
          chatJson.result.username.trim()
        ) {
          username = `@${chatJson.result.username.trim().replace(/^@/, '')}`;
        }
      }
    }

    return { memberCount, title, username, numericChatId, error };
  } catch (err) {
    return {
      memberCount: null,
      error:
        err instanceof Error
          ? err.message.slice(0, 140)
          : 'Unable to query Telegram stats',
    };
  }
}

export async function getTelegramStatsSnapshot(
  forceRefresh = false,
  allowForceBypass = true
): Promise<TelegramStatsSnapshot> {
  const now = Date.now();
  const canBypass =
    forceRefresh &&
    (allowForceBypass ||
      !telegramStatsCache ||
      now - telegramStatsCache.fetchedAt >= 15_000);
  if (
    !canBypass &&
    telegramStatsCache &&
    now - telegramStatsCache.fetchedAt < TELEGRAM_STATS_CACHE_TTL_MS
  ) {
    return telegramStatsCache;
  }

  const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  const tgChatId = process.env.TELEGRAM_CHAT_ID?.trim() || '';
  const tgVipChatId = process.env.TELEGRAM_VIP_CHAT_ID?.trim() || '';

  const [free, vip] = await Promise.all([
    fetchSingleTelegramChatStats(tgToken, tgChatId),
    fetchSingleTelegramChatStats(tgToken, tgVipChatId),
  ]);

  if (free.numericChatId) freeNumericChatId = free.numericChatId;
  if (vip.numericChatId) vipNumericChatId = vip.numericChatId;

  const snapshot: TelegramStatsSnapshot = {
    fetchedAt: now,
    free,
    vip,
  };
  telegramStatsCache = snapshot;
  return snapshot;
}

export async function pollTelegramReactions(force = false): Promise<void> {
  const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  if (!tgToken) {
    telegramReactionMode = 'unconfigured';
    return;
  }
  const now = Date.now();
  if (!force && now - telegramReactionLastPolledAt < 12_000) {
    return;
  }
  if (telegramReactionPollInFlight) {
    return telegramReactionPollInFlight;
  }

  const run = async () => {
    const base = `https://api.telegram.org/bot${encodeURIComponent(tgToken)}`;
    try {
      if (force || Date.now() - telegramReactionWebhookCheckedAt > 300_000) {
        telegramReactionWebhookCheckedAt = Date.now();
        const whRes = await fetch(`${base}/getWebhookInfo`, {
          signal: AbortSignal.timeout(4000),
        });
        if (whRes.ok) {
          const whJson = (await whRes.json()) as {
            ok?: boolean;
            result?: { url?: string };
          };
          const hasWh = Boolean(whJson.ok && whJson.result?.url?.trim());
          telegramReactionWebhookActive = hasWh;
          if (hasWh) {
            telegramReactionMode = 'webhook';
            telegramReactionLastPolledAt = Date.now();
            telegramReactionPollError = null;
            return;
          }
        }
      } else if (telegramReactionWebhookActive) {
        telegramReactionMode = 'webhook';
        telegramReactionLastPolledAt = Date.now();
        return;
      }

      const updatesRes = await fetch(`${base}/getUpdates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          offset: telegramReactionUpdateOffset,
          limit: 100,
          timeout: 0,
          allowed_updates: [
            'message_reaction_count',
            'message_reaction',
            'chat_member',
            'chat_join_request',
            'message',
          ],
        }),
        signal: AbortSignal.timeout(4500),
      });

      telegramReactionLastPolledAt = Date.now();
      if (updatesRes.status === 409) {
        telegramReactionMode = 'conflict';
        telegramReactionWebhookActive = true;
        telegramReactionPollError =
          'Telegram webhook active on bot; polling paused.';
        return;
      }
      if (!updatesRes.ok) {
        telegramReactionPollError = `Telegram HTTP ${updatesRes.status}`;
        return;
      }
      const updatesJson = (await updatesRes.json()) as {
        ok?: boolean;
        description?: string;
        result?: Array<TelegramReactionUpdatePayload & Record<string, unknown>>;
      };
      if (!updatesJson.ok || !Array.isArray(updatesJson.result)) {
        telegramReactionPollError = updatesJson.description
          ? String(updatesJson.description).slice(0, 140)
          : 'Unable to fetch Telegram reaction updates';
        return;
      }

      telegramReactionMode = 'polling';
      telegramReactionPollError = null;
      let maxUpdateId = telegramReactionUpdateOffset - 1;
      for (const upd of updatesJson.result) {
        if (typeof upd.update_id === 'number' && upd.update_id > maxUpdateId) {
          maxUpdateId = upd.update_id;
        }
        applyTelegramReactionUpdate(upd, false);
        await captureTelegramMembershipUpdate(upd, tgToken);
      }
      // On serverless cold starts, avoid discarding unconfirmed updates unless queue nears 100
      if (
        updatesJson.result.length >= 90 &&
        maxUpdateId >= telegramReactionUpdateOffset
      ) {
        telegramReactionUpdateOffset = maxUpdateId + 1;
      }
    } catch (err) {
      telegramReactionLastPolledAt = Date.now();
      telegramReactionPollError =
        err instanceof Error
          ? err.message.slice(0, 140)
          : 'Network error polling Telegram reactions';
    }
  };

  telegramReactionPollInFlight = run().finally(() => {
    telegramReactionPollInFlight = null;
  });
  return telegramReactionPollInFlight;
}

function timingSafeSecretEquals(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface TelegramVipMemberJoinedRecord {
  userId: number;
  userChatId?: number;
  username?: string;
  inviteLink?: string;
  memberUid?: string;
  chatId: number | string;
  joinedAt: number;
  pendingJoinRequest?: boolean;
  welcomeDmSentAt?: number;
}

interface TelegramVipRegistryEntry {
  uid: string;
  displayName: string;
  username?: string;
  userId?: number;
  inviteLink?: string;
  expiresAtMs: number;
  durationDays: number;
  status: 'APPROVED' | 'REVOKED' | 'EXPIRED';
  welcomeDmSentAt?: number;
  updatedAt: number;
}

const TELEGRAM_VIP_MEMBERS_CACHE_PATH = path.join(
  os.tmpdir(),
  'fbm_tg_vip_members.json'
);
const TELEGRAM_VIP_REGISTRY_CACHE_PATH = path.join(
  os.tmpdir(),
  'fbm_tg_vip_registry.json'
);
const recentVipJoinedMembers: TelegramVipMemberJoinedRecord[] = [];
const vipRegistryEntries: TelegramVipRegistryEntry[] = [];
const repliedStartMessageIds = new Set<number>();

try {
  if (fs.existsSync(TELEGRAM_VIP_MEMBERS_CACHE_PATH)) {
    const parsed = JSON.parse(
      fs.readFileSync(TELEGRAM_VIP_MEMBERS_CACHE_PATH, 'utf8')
    ) as TelegramVipMemberJoinedRecord[];
    if (Array.isArray(parsed)) {
      for (const item of parsed.slice(0, 80)) {
        if (item && typeof item.userId === 'number') {
          recentVipJoinedMembers.push(item);
        }
      }
    }
  }
  if (fs.existsSync(TELEGRAM_VIP_REGISTRY_CACHE_PATH)) {
    const parsedReg = JSON.parse(
      fs.readFileSync(TELEGRAM_VIP_REGISTRY_CACHE_PATH, 'utf8')
    ) as TelegramVipRegistryEntry[];
    if (Array.isArray(parsedReg)) {
      for (const entry of parsedReg.slice(0, 200)) {
        if (entry && typeof entry.uid === 'string') {
          vipRegistryEntries.push(entry);
        }
      }
    }
  }
} catch {
  // Ignore cache load errors
}

function persistVipJoinedMembersCache(): void {
  try {
    fs.writeFileSync(
      TELEGRAM_VIP_MEMBERS_CACHE_PATH,
      JSON.stringify(recentVipJoinedMembers.slice(0, 80)),
      'utf8'
    );
  } catch {
    // Ignore non-fatal cache write error
  }
}

function persistVipRegistryCache(): void {
  try {
    fs.writeFileSync(
      TELEGRAM_VIP_REGISTRY_CACHE_PATH,
      JSON.stringify(vipRegistryEntries.slice(0, 200)),
      'utf8'
    );
  } catch {
    // Ignore non-fatal cache write error
  }
}

function upsertVipRegistryEntry(
  partial: Partial<TelegramVipRegistryEntry> & { uid: string }
): void {
  const cleanUser = partial.username
    ? partial.username.trim().replace(/^@+/, '').toLowerCase()
    : undefined;
  const idx = vipRegistryEntries.findIndex((e) => e.uid === partial.uid);
  if (idx >= 0) {
    const prev = vipRegistryEntries[idx];
    const next: TelegramVipRegistryEntry = {
      uid: prev.uid,
      displayName: partial.displayName || prev.displayName,
      username: cleanUser || prev.username,
      userId: partial.userId ?? prev.userId,
      inviteLink: partial.inviteLink || prev.inviteLink,
      expiresAtMs:
        partial.expiresAtMs !== undefined ? partial.expiresAtMs : prev.expiresAtMs,
      durationDays:
        partial.durationDays !== undefined ? partial.durationDays : prev.durationDays,
      status: partial.status ?? prev.status,
      welcomeDmSentAt: partial.welcomeDmSentAt ?? prev.welcomeDmSentAt,
      updatedAt: Date.now(),
    };
    vipRegistryEntries.splice(idx, 1);
    vipRegistryEntries.unshift(next);
  } else {
    vipRegistryEntries.unshift({
      uid: partial.uid,
      displayName: partial.displayName || 'VIP Member',
      username: cleanUser,
      userId: partial.userId,
      inviteLink: partial.inviteLink,
      expiresAtMs: partial.expiresAtMs ?? 0,
      durationDays: partial.durationDays ?? 0,
      status: partial.status ?? 'APPROVED',
      welcomeDmSentAt: partial.welcomeDmSentAt,
      updatedAt: Date.now(),
    });
    if (vipRegistryEntries.length > 200) vipRegistryEntries.pop();
  }
  persistVipRegistryCache();
}

function findMatchingVipRegistryEntry(params: {
  memberUid?: string;
  inviteLink?: string;
  username?: string;
  userId?: number;
}): TelegramVipRegistryEntry | undefined {
  const cleanUser = params.username
    ? params.username.trim().replace(/^@+/, '').toLowerCase()
    : '';
  return vipRegistryEntries.find(
    (e) =>
      (params.memberUid && e.uid === params.memberUid) ||
      (params.userId && e.userId === params.userId) ||
      (params.inviteLink && e.inviteLink && e.inviteLink === params.inviteLink) ||
      (cleanUser && e.username && e.username === cleanUser)
  );
}

function upsertVipJoinedMember(rec: TelegramVipMemberJoinedRecord): void {
  const existingIdx = recentVipJoinedMembers.findIndex(
    (m) => m.userId === rec.userId
  );
  if (existingIdx >= 0) {
    const prev = recentVipJoinedMembers[existingIdx];
    const merged: TelegramVipMemberJoinedRecord = {
      userId: rec.userId,
      userChatId: rec.userChatId ?? prev.userChatId,
      username: rec.username || prev.username,
      inviteLink: rec.inviteLink || prev.inviteLink,
      memberUid: rec.memberUid || prev.memberUid,
      chatId: rec.chatId || prev.chatId,
      joinedAt: Math.max(rec.joinedAt, prev.joinedAt),
      pendingJoinRequest:
        rec.pendingJoinRequest !== undefined
          ? rec.pendingJoinRequest
          : prev.pendingJoinRequest,
      welcomeDmSentAt: rec.welcomeDmSentAt ?? prev.welcomeDmSentAt,
    };
    recentVipJoinedMembers.splice(existingIdx, 1);
    recentVipJoinedMembers.unshift(merged);
  } else {
    recentVipJoinedMembers.unshift(rec);
    if (recentVipJoinedMembers.length > 80) recentVipJoinedMembers.pop();
  }
  persistVipJoinedMembersCache();
}

async function sendPrivateVipWelcomeDm(options: {
  tgBase: string;
  targetChatId: number | string;
  displayName: string;
  username?: string;
  durationDays: number;
  expiresAtMs: number;
  inviteLink?: string;
  tradesUrl?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const {
    tgBase,
    targetChatId,
    displayName,
    username,
    durationDays,
    expiresAtMs,
    inviteLink,
    tradesUrl,
  } = options;
  const cleanHandle = username ? username.trim().replace(/^@+/, '') : '';
  const mentionHtml = cleanHandle
    ? `<b>${escapeHtml(displayName)}</b> (@${escapeHtml(cleanHandle)})`
    : `<b>${escapeHtml(displayName)}</b>`;
  const isLifetime = expiresAtMs === 0;
  const exactExpiryDate = isLifetime
    ? 'Lifetime Access (Never Expires)'
    : `${new Date(expiresAtMs).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      })} UTC`;
  const daysText = isLifetime
    ? 'Lifetime Access'
    : durationDays > 0
    ? `${durationDays} Day${durationDays === 1 ? '' : 's'}`
    : `${Math.max(1, Math.ceil((expiresAtMs - Date.now()) / 86_400_000))} Days`;

  const dmLines = [
    '👑 <b>FBM FOREX — WELCOME TO VIP</b>',
    `Welcome ${mentionHtml} to the official <b>FBM FOREX VIP Channel</b>!`,
    `• <b>Membership Duration:</b> ${escapeHtml(daysText)}\n• <b>Access Expires:</b> ${escapeHtml(exactExpiryDate)}`,
    inviteLink
      ? '👇 Tap below, then confirm Join in Telegram to enter the private <b>FBM FOREX VIP Channel</b>. This personal link remains valid during your membership:'
      : 'Your VIP access is approved, but a working channel invite could not be created. Please contact the owner for a new invite link.',
  ];
  const buttons: Array<Array<{ text: string; url: string }>> = [];
  if (inviteLink) {
    buttons.push([{ text: '🚀 Join VIP Telegram Channel', url: inviteLink }]);
  }
  if (tradesUrl && tradesUrl.startsWith('https://')) {
    buttons.push([{ text: '🔓 Open VIP Signal Desk', url: tradesUrl }]);
  }

  try {
    const dmResp = await fetch(`${tgBase}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: targetChatId,
        text: dmLines.join('\n\n'),
        parse_mode: 'HTML',
        ...(buttons.length > 0
          ? { reply_markup: { inline_keyboard: buttons } }
          : {}),
      }),
      signal: AbortSignal.timeout(4500),
    });
    const dmJson = (await dmResp.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
    };
    if (dmResp.ok && dmJson.ok) {
      return { ok: true };
    }
    const desc = String(dmJson.description || '');
    const isBotInitErr = /can't initiate conversation|chat not found|user is deactivated/i.test(desc);
    return {
      ok: false,
      error: isBotInitErr
        ? 'User must start the Telegram bot first (send /start to bot). VIP invite link is ready on their card.'
        : desc.slice(0, 180) || 'Member must tap Join Link or Connect Telegram Bot to receive their private welcome DM.',
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message.slice(0, 180) : 'DM failed',
    };
  }
}

async function captureTelegramMembershipUpdate(
  raw: Record<string, unknown>,
  tgToken?: string
): Promise<void> {
  const cm = raw.chat_member as
    | {
        chat?: { id?: number | string };
        from?: { id?: number; username?: string };
        new_chat_member?: { status?: string; user?: { id?: number; username?: string } };
        invite_link?: { invite_link?: string };
      }
    | undefined;
  if (cm && cm.chat && cm.new_chat_member) {
    const isMember =
      cm.new_chat_member.status === 'member' ||
      cm.new_chat_member.status === 'administrator' ||
      cm.new_chat_member.status === 'restricted';
    const user = cm.new_chat_member.user || cm.from;
    if (isMember && user && typeof user.id === 'number') {
      const regMatch = findMatchingVipRegistryEntry({
        inviteLink: cm.invite_link?.invite_link,
        username: user.username,
        userId: user.id,
      });
      if (regMatch) {
        upsertVipRegistryEntry({
          uid: regMatch.uid,
          username: user.username,
        });
      }
      upsertVipJoinedMember({
        userId: user.id,
        username: user.username || undefined,
        inviteLink: cm.invite_link?.invite_link,
        memberUid: regMatch?.uid,
        chatId: cm.chat.id ?? '',
        joinedAt: Date.now(),
        pendingJoinRequest: false,
      });
    }
  }

  const cjr = raw.chat_join_request as
    | {
        chat?: { id?: number | string };
        from?: { id?: number; username?: string; first_name?: string };
        user_chat_id?: number;
        invite_link?: { invite_link?: string };
      }
    | undefined;
  if (cjr && cjr.from && cjr.chat && typeof cjr.from.id === 'number') {
    const reqUserId = cjr.from.id;
    const reqUserChatId =
      typeof cjr.user_chat_id === 'number' ? cjr.user_chat_id : reqUserId;
    const reqUsername = cjr.from.username || undefined;
    const reqInviteLink = cjr.invite_link?.invite_link;
    const reqChatId = cjr.chat.id ?? '';
    const regMatch = findMatchingVipRegistryEntry({
      inviteLink: reqInviteLink,
      username: reqUsername,
      userId: reqUserId,
    });
    const vipMember = reqInviteLink
      ? await getVipMemberForJoinRequest(reqInviteLink)
      : null;

    let approvedNow = false;
    let declinedNow = false;
    let welcomeSentNowAt = vipMember?.telegramWelcomeSentAt;
    const tgBase = tgToken
      ? `https://api.telegram.org/bot${encodeURIComponent(tgToken)}`
      : '';
    const configuredVipChat = process.env.TELEGRAM_VIP_CHAT_ID?.trim() || '';
    const isVipChannelReq =
      configuredVipChat
        ? String(reqChatId) === vipNumericChatId ||
          String(reqChatId) === configuredVipChat
        : Boolean(vipMember || (reqInviteLink && regMatch));
    const canApproveJoinRequest = canApproveVipJoinRequest(
      vipMember,
      String(reqUserId)
    );

    if (tgBase && isVipChannelReq) {
      if (!canApproveJoinRequest) {
        try {
          const declineRes = await fetch(
            `${tgBase}/declineChatJoinRequest`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: reqChatId,
                user_id: reqUserId,
              }),
              signal: AbortSignal.timeout(4500),
            }
          );
          const declineJson = (await declineRes.json().catch(() => ({}))) as {
            ok?: boolean;
          };
          declinedNow = declineRes.ok && declineJson.ok === true;
        } catch {
          declinedNow = false;
        }
      } else if (vipMember) {
        try {
          await fetch(`${tgBase}/unbanChatMember`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: reqChatId,
              user_id: reqUserId,
              only_if_banned: true,
            }),
            signal: AbortSignal.timeout(4000),
          }).catch(() => null);

          const appRes = await fetch(`${tgBase}/approveChatJoinRequest`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: reqChatId,
              user_id: reqUserId,
            }),
            signal: AbortSignal.timeout(4500),
          });
          const appJson = (await appRes.json().catch(() => ({}))) as {
            ok?: boolean;
            description?: string;
          };
          if (
            (appRes.ok && appJson.ok) ||
            (appJson.description &&
              /USER_ALREADY_PARTICIPANT|HIDE_REQUESTER_MISSING/i.test(
                appJson.description
              ))
          ) {
            approvedNow = true;
            if (!vipMember.telegramWelcomeSentAt) {
              const expiresAtMs = vipMember.expiresAtMs ?? 0;
              const durationDays =
                expiresAtMs > 0
                  ? Math.max(
                      0,
                      Math.ceil((expiresAtMs - Date.now()) / 86_400_000)
                    )
                  : 0;
              const dmRes = await sendPrivateVipWelcomeDm({
                tgBase,
                targetChatId: reqUserChatId,
                displayName: vipMember.displayName || 'VIP Member',
                username: reqUsername || vipMember.telegramUsername,
                durationDays,
                expiresAtMs,
                inviteLink: reqInviteLink,
              });
              if (dmRes.ok) {
                welcomeSentNowAt = Date.now();
                await markVipWelcomeSent(
                  vipMember.uid,
                  vipMember.telegramUserId,
                  welcomeSentNowAt
                );
              }
            }
            upsertVipRegistryEntry({
              uid: vipMember.uid,
              displayName: vipMember.displayName,
              userId: reqUserId,
              username: reqUsername,
              inviteLink: reqInviteLink,
              expiresAtMs: vipMember.expiresAtMs ?? 0,
              welcomeDmSentAt: welcomeSentNowAt ?? regMatch?.welcomeDmSentAt,
            });
          }
        } catch {
          // Will be retried by admin sync if transient error
        }
      }
    }

    upsertVipJoinedMember({
      userId: reqUserId,
      userChatId: reqUserChatId,
      username: reqUsername,
      inviteLink: reqInviteLink,
      memberUid: vipMember?.uid ?? regMatch?.uid,
      chatId: reqChatId,
      joinedAt: Date.now(),
      pendingJoinRequest: !approvedNow && !declinedNow,
      welcomeDmSentAt: welcomeSentNowAt,
    });
  }

  const msg = raw.message as
    | {
        message_id?: number;
        date?: number;
        text?: string;
        chat?: { id?: number | string; type?: string };
        from?: {
          id?: number;
          username?: string;
          first_name?: string;
          last_name?: string;
          is_bot?: boolean;
        };
      }
    | undefined;
  if (
    msg &&
    msg.chat?.type === 'private' &&
    msg.from &&
    !msg.from.is_bot &&
    typeof msg.from.id === 'number'
  ) {
    const text = typeof msg.text === 'string' ? msg.text.trim() : '';
    const linkToken = getTelegramLinkTokenFromStart(text);
    if (linkToken !== undefined) {
      let replyText =
        'This Telegram link is invalid, expired, or already used. Generate a new link from the website.';
      if (linkToken && Number.isSafeInteger(msg.from.id) && msg.from.id > 0) {
        const telegramUsername =
          typeof msg.from.username === 'string' &&
          /^[a-zA-Z0-9_]{5,32}$/.test(msg.from.username)
            ? msg.from.username.toLowerCase()
            : undefined;
        const firstName =
          typeof msg.from.first_name === 'string' &&
          msg.from.first_name.trim()
            ? msg.from.first_name.trim().slice(0, 64)
            : 'Telegram user';
        const lastName =
          typeof msg.from.last_name === 'string' && msg.from.last_name.trim()
            ? msg.from.last_name.trim().slice(0, 64)
            : undefined;
        try {
          const account = await consumeTelegramLinkChallenge(
            linkToken,
            {
              telegramUserId: String(msg.from.id),
              username: telegramUsername,
              firstName,
              lastName,
              allowsWriteToPm: true,
              linkedAtMs: Date.now(),
            }
          );
          replyText = `Telegram is connected to your FBM Forex account${
            account.username ? ` as @${account.username}` : ''
          }. You can return to the website.`;
        } catch (err) {
          if (err instanceof TelegramAccountLinkError) {
            replyText =
              'This Telegram account or website account is already linked elsewhere. Contact the website owner if you need help.';
          } else if (!(err instanceof TelegramLinkTokenError)) {
            throw err;
          }
        }
      }

      if (!tgToken) {
        throw new Error('Telegram bot token is not configured for the webhook.');
      }
      const tgBase = `https://api.telegram.org/bot${encodeURIComponent(tgToken)}`;
      const replyResponse = await fetch(`${tgBase}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: msg.chat.id,
          text: replyText,
        }),
        signal: AbortSignal.timeout(4500),
      });
      const replyJson = (await replyResponse.json().catch(() => ({}))) as {
        ok?: boolean;
      };
      if (!replyResponse.ok || replyJson.ok !== true) {
        throw new Error(
          `Telegram account-link reply failed (HTTP ${replyResponse.status}).`
        );
      }
      return;
    }

    const startMatch = text.match(
      /^\/start(?:@\w+)?(?:\s+(?:vip_)?([a-zA-Z0-9_-]{6,128}))?/i
    );
    const memberUid = startMatch?.[1];
    upsertVipJoinedMember({
      userId: msg.from.id,
      userChatId: Number(msg.chat.id ?? msg.from.id),
      username: msg.from.username || undefined,
      memberUid,
      chatId: msg.chat.id ?? msg.from.id,
      joinedAt: Date.now(),
    });
    if (memberUid) {
      upsertVipRegistryEntry({
        uid: memberUid,
        username: msg.from.username || undefined,
      });
    }

    const msgId = typeof msg.message_id === 'number' ? msg.message_id : 0;
    const isFreshStart =
      typeof msg.date !== 'number' ||
      Math.floor(Date.now() / 1000) - msg.date < 600;
    if (
      tgToken &&
      text.startsWith('/start') &&
      isFreshStart &&
      (!msgId || !repliedStartMessageIds.has(msgId))
    ) {
      if (msgId) repliedStartMessageIds.add(msgId);
      const base = `https://api.telegram.org/bot${encodeURIComponent(tgToken)}`;
      void fetch(`${base}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: msg.from.id,
          text: 'Welcome to the FBM Forex bot. To securely connect this Telegram account to your website account, sign in on the website and use the Connect Telegram button.',
        }),
        signal: AbortSignal.timeout(4000),
      }).catch(() => null);
    }
  }
}

function resolveWebhookSecret(tgToken: string): string {
  const explicit = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (explicit) return explicit;
  if (!tgToken) return '';
  return crypto
    .createHmac('sha256', tgToken)
    .update('fbm-forex-tg-webhook-secret-v1')
    .digest('hex')
    .slice(0, 40);
}

export interface TelegramWebhookInfoSnapshot {
  webhookConfigured: boolean;
  webhookUrl: string | null;
  webhookSecretConfigured: boolean;
  webhookPendingCount: number;
  webhookLastError: string | null;
}

async function getTelegramWebhookInfoSnapshot(
  tgToken: string
): Promise<TelegramWebhookInfoSnapshot> {
  const secretConfigured = Boolean(resolveWebhookSecret(tgToken));
  if (!tgToken) {
    return {
      webhookConfigured: false,
      webhookUrl: null,
      webhookSecretConfigured: false,
      webhookPendingCount: 0,
      webhookLastError: null,
    };
  }
  try {
    const base = `https://api.telegram.org/bot${encodeURIComponent(tgToken)}`;
    const resp = await fetch(`${base}/getWebhookInfo`, {
      signal: AbortSignal.timeout(4500),
    });
    if (!resp.ok) {
      return {
        webhookConfigured: telegramReactionWebhookActive,
        webhookUrl: null,
        webhookSecretConfigured: secretConfigured,
        webhookPendingCount: 0,
        webhookLastError: `Telegram HTTP ${resp.status}`,
      };
    }
    const json = (await resp.json()) as {
      ok?: boolean;
      result?: {
        url?: string;
        pending_update_count?: number;
        last_error_message?: string;
      };
    };
    const url = json.result?.url?.trim() || null;
    const active = Boolean(json.ok && url);
    telegramReactionWebhookActive = active;
    telegramReactionWebhookCheckedAt = Date.now();
    if (active) {
      telegramReactionMode = 'webhook';
    } else if (telegramReactionMode === 'webhook') {
      telegramReactionMode = 'polling';
    }
    return {
      webhookConfigured: active,
      webhookUrl: url,
      webhookSecretConfigured: secretConfigured,
      webhookPendingCount:
        typeof json.result?.pending_update_count === 'number'
          ? json.result.pending_update_count
          : 0,
      webhookLastError: json.result?.last_error_message?.trim()
        ? json.result.last_error_message.trim().slice(0, 180)
        : null,
    };
  } catch (err) {
    return {
      webhookConfigured: telegramReactionWebhookActive,
      webhookUrl: null,
      webhookSecretConfigured: secretConfigured,
      webhookPendingCount: 0,
      webhookLastError:
        err instanceof Error
          ? err.message.slice(0, 180)
          : 'Unable to check webhook info',
    };
  }
}

export async function processTelegramWebhook(
  providedSecretHeader: string | null | undefined,
  body: unknown
): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
  const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  const expectedSecret = resolveWebhookSecret(tgToken);
  if (!expectedSecret) {
    return {
      ok: false,
      status: 503,
      body: { error: 'TELEGRAM_BOT_TOKEN is not configured on the server.' },
    };
  }
  const provided = typeof providedSecretHeader === 'string' ? providedSecretHeader.trim() : '';
  if (!provided || !timingSafeSecretEquals(provided, expectedSecret)) {
    return {
      ok: false,
      status: 401,
      body: { error: 'Invalid webhook secret token' },
    };
  }
  if (body && typeof body === 'object') {
    const raw = body as Record<string, unknown>;
    if (raw.message_reaction || raw.message_reaction_count) {
      applyTelegramReactionUpdate(body as TelegramReactionUpdatePayload, true);
    }
    await captureTelegramMembershipUpdate(raw, tgToken);
    telegramReactionMode = 'webhook';
    telegramReactionWebhookActive = true;
    telegramReactionLastPolledAt = Date.now();
  }
  return { ok: true, status: 200, body: { ok: true } };
}

export async function getTelegramReactionsPayload(
  forceRequested: boolean,
  isOwner: boolean
): Promise<{
  ok: true;
  configured: boolean;
  mode: string;
  lastPolledAt: number;
  error: string | null;
  botUsername: string | null;
  vipJoinedMembers: TelegramVipMemberJoinedRecord[];
  reactionsByRef: Record<
    string,
    {
      totalCount: number;
      summary: string;
      breakdown: Array<{ emoji: string; count: number }>;
    }
  >;
}> {
  const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  const tgChatId = process.env.TELEGRAM_CHAT_ID?.trim() || '';
  const tgVipChatId = process.env.TELEGRAM_VIP_CHAT_ID?.trim() || '';
  if (!tgToken || (!tgChatId && !tgVipChatId)) {
    return {
      ok: true,
      configured: false,
      mode: 'unconfigured',
      lastPolledAt: 0,
      error: null,
      botUsername: null,
      vipJoinedMembers: recentVipJoinedMembers,
      reactionsByRef: {},
    };
  }
  const botUsername = await resolveTelegramBotUsername(tgToken);

  const canForce =
    forceRequested &&
    (isOwner || Date.now() - telegramReactionLastPolledAt >= 10_000);
  if ((tgChatId && !freeNumericChatId) || (tgVipChatId && !vipNumericChatId)) {
    await getTelegramStatsSnapshot(false, false);
  }
  if (canForce || Date.now() - telegramReactionLastPolledAt > 18_000) {
    await pollTelegramReactions(canForce);
  }

  const reactionsByRef: Record<
    string,
    {
      totalCount: number;
      summary: string;
      breakdown: Array<{ emoji: string; count: number }>;
    }
  > = {};

  for (const [storeKey, entry] of telegramReactionsStore.entries()) {
    const sepIdx = storeKey.lastIndexOf(':');
    if (sepIdx <= 0) continue;
    const chatIdStr = storeKey.slice(0, sepIdx);
    const msgIdStr = storeKey.slice(sepIdx + 1);
    if (!/^\d+$/.test(msgIdStr)) continue;

    const refKeys = [`free:${msgIdStr}`, `vip:${msgIdStr}`, msgIdStr];
    if (
      (freeNumericChatId && chatIdStr === freeNumericChatId) ||
      (tgChatId && chatIdStr === tgChatId)
    ) {
      refKeys.push(`free:${msgIdStr}`);
    } else if (
      (vipNumericChatId && chatIdStr === vipNumericChatId) ||
      (tgVipChatId && chatIdStr === tgVipChatId)
    ) {
      refKeys.push(`vip:${msgIdStr}`);
    }

    const breakdown = Object.entries(entry.byEmoji)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([emoji, count]) => ({ emoji, count }));
    const summary = breakdown
      .slice(0, 4)
      .map((b) => `${b.emoji} ${b.count}`)
      .join(' · ')
      .slice(0, 120);

    const reactionPayload = {
      totalCount: entry.totalCount,
      summary,
      breakdown,
    };
    for (const rk of refKeys) {
      reactionsByRef[rk] = reactionPayload;
    }
  }

  return {
    ok: true,
    configured: true,
    mode: telegramReactionMode,
    lastPolledAt: telegramReactionLastPolledAt,
    error: telegramReactionPollError,
    botUsername,
    vipJoinedMembers: recentVipJoinedMembers,
    reactionsByRef,
  };
}

export async function getPublicTelegramStatsPayload(forceRequested: boolean): Promise<{
  freeConfigured: boolean;
  freeMemberCount: number | null;
  freeTitle?: string | null;
  freeUsername?: string | null;
  updatedAt: number;
}> {
  const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const tgChatId = process.env.TELEGRAM_CHAT_ID?.trim();
  const freeConfigured = Boolean(tgToken && tgChatId);
  if (!freeConfigured) {
    return {
      freeConfigured: false,
      freeMemberCount: null,
      updatedAt: Date.now(),
    };
  }

  const snapshot = await getTelegramStatsSnapshot(forceRequested, false);
  return {
    freeConfigured: true,
    freeMemberCount: snapshot.free.memberCount,
    freeTitle: snapshot.free.title ?? null,
    freeUsername: snapshot.free.username ?? null,
    updatedAt: snapshot.fetchedAt,
  };
}

export async function getOwnerAlertConfigStatus(forceRefresh: boolean): Promise<{
  telegramConfigured: boolean;
  vipTelegramConfigured: boolean;
  emailConfigured: boolean;
  cloudinaryConfigured: boolean;
  geminiConfigured: boolean;
  freeMemberCount: number | null;
  freeChatTitle: string | null;
  freeStatsError: string | null;
  vipMemberCount: number | null;
  vipChatTitle: string | null;
  vipStatsError: string | null;
  statsUpdatedAt: number | null;
  webhookConfigured: boolean;
  webhookUrl: string | null;
  webhookSecretConfigured: boolean;
  webhookPendingCount: number;
  webhookLastError: string | null;
}> {
  const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  const telegramConfigured = Boolean(
    tgToken && process.env.TELEGRAM_CHAT_ID?.trim()
  );
  const vipTelegramConfigured = Boolean(
    tgToken && process.env.TELEGRAM_VIP_CHAT_ID?.trim()
  );
  const emailEnabled = process.env.ENABLE_EMAIL_ALERTS === 'true';
  const emailConfigured =
    emailEnabled &&
    Boolean(
      process.env.RESEND_API_KEY?.trim() && process.env.ALERT_FROM_EMAIL?.trim()
    );
  const cloudinaryConfigured = Boolean(getCloudinaryCredentials());
  const geminiKey = process.env.GEMINI_API_KEY?.trim() || '';
  const geminiConfigured = Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY');

  const [stats, webhookInfo] = await Promise.all([
    telegramConfigured || vipTelegramConfigured
      ? getTelegramStatsSnapshot(forceRefresh, true)
      : Promise.resolve(null),
    getTelegramWebhookInfoSnapshot(tgToken),
  ]);

  return {
    telegramConfigured,
    vipTelegramConfigured,
    emailConfigured,
    cloudinaryConfigured,
    geminiConfigured,
    freeMemberCount: stats?.free.memberCount ?? null,
    freeChatTitle: stats?.free.title ?? null,
    freeStatsError: stats?.free.error ?? null,
    vipMemberCount: stats?.vip.memberCount ?? null,
    vipChatTitle: stats?.vip.title ?? null,
    vipStatsError: stats?.vip.error ?? null,
    statsUpdatedAt: stats?.fetchedAt ?? null,
    webhookConfigured: webhookInfo.webhookConfigured,
    webhookUrl: webhookInfo.webhookUrl,
    webhookSecretConfigured: webhookInfo.webhookSecretConfigured,
    webhookPendingCount: webhookInfo.webhookPendingCount,
    webhookLastError: webhookInfo.webhookLastError,
  };
}

export async function setupTelegramWebhook(input: {
  action?: unknown;
  bodySiteUrl?: unknown;
  requestOriginMeta?: {
    forwardedProto?: string;
    host?: string;
    protocol?: string;
  };
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  if (!tgToken) {
    return {
      status: 400,
      body: {
        ok: false,
        error: 'TELEGRAM_BOT_TOKEN is not configured in Secrets.',
      },
    };
  }

  const base = `https://api.telegram.org/bot${encodeURIComponent(tgToken)}`;
  const actionStr = cleanStr(input.action, 32).toUpperCase();

  if (actionStr === 'DELETE_WEBHOOK') {
    try {
      const delRes = await fetch(`${base}/deleteWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ drop_pending_updates: false }),
        signal: AbortSignal.timeout(5000),
      });
      const delJson = (await delRes.json().catch(() => ({}))) as {
        ok?: boolean;
        description?: string;
      };
      if (!delRes.ok || !delJson.ok) {
        return {
          status: 502,
          body: {
            ok: false,
            error: String(
              delJson.description || `Telegram HTTP ${delRes.status}`
            ).slice(0, 180),
          },
        };
      }
      telegramReactionWebhookActive = false;
      telegramReactionWebhookCheckedAt = Date.now();
      telegramReactionMode = 'polling';
      telegramReactionPollError = null;
      const statusPayload = await getOwnerAlertConfigStatus(false);
      return {
        status: 200,
        body: {
          ok: true,
          action: 'DELETE_WEBHOOK',
          ...statusPayload,
        },
      };
    } catch (err) {
      return {
        status: 502,
        body: {
          ok: false,
          error:
            err instanceof Error
              ? err.message.slice(0, 180)
              : 'Network error removing Telegram webhook.',
        },
      };
    }
  }

  const publicSite = resolvePublicSiteUrl({
    bodySiteUrl: input.bodySiteUrl,
    forwardedProto: input.requestOriginMeta?.forwardedProto,
    host: input.requestOriginMeta?.host,
    protocol: input.requestOriginMeta?.protocol,
  });
  const webhookUrl = publicSite ? `${publicSite}/api/telegram-webhook` : '';

  if (!webhookUrl || !isValidPublicHttpsUrl(webhookUrl)) {
    return {
      status: 400,
      body: {
        ok: false,
        error:
          'A public HTTPS site URL is required for Telegram webhooks (cannot register localhost). Open via your public HTTPS URL or set APP_URL.',
      },
    };
  }

  const secretToken = resolveWebhookSecret(tgToken);
  try {
    const setRes = await fetch(`${base}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: webhookUrl,
        secret_token: secretToken,
        allowed_updates: [
          'message_reaction_count',
          'message_reaction',
          'chat_member',
          'chat_join_request',
          'message',
        ],
        drop_pending_updates: false,
      }),
      signal: AbortSignal.timeout(5500),
    });
    const setJson = (await setRes.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
    };
    if (!setRes.ok || !setJson.ok) {
      return {
        status: 502,
        body: {
          ok: false,
          error: String(
            setJson.description || `Telegram setWebhook HTTP ${setRes.status}`
          ).slice(0, 180),
        },
      };
    }
    telegramReactionWebhookActive = true;
    telegramReactionWebhookCheckedAt = Date.now();
    telegramReactionMode = 'webhook';
    telegramReactionPollError = null;

    const statusPayload = await getOwnerAlertConfigStatus(false);
    return {
      status: 200,
      body: {
        ...statusPayload,
        ok: true,
        action: 'SET_WEBHOOK',
        webhookUrl: statusPayload.webhookUrl || webhookUrl,
      },
    };
  } catch (err) {
    return {
      status: 502,
      body: {
        ok: false,
        error:
          err instanceof Error
            ? err.message.slice(0, 180)
            : 'Network error calling Telegram setWebhook.',
      },
    };
  }
}

function buildTelegramLinksBlock(options: {
  tradesUrl: string;
  liveChatUrl: string;
  primaryPromptHtml: string;
  primaryPromptPlain: string;
}): { html: string; plain: string } {
  const { tradesUrl, liveChatUrl, primaryPromptHtml, primaryPromptPlain } = options;
  if (!liveChatUrl && !tradesUrl) {
    return { html: '', plain: '' };
  }
  const hasHttpsChat = liveChatUrl.startsWith('https://');
  const hasHttpsTrades = tradesUrl.startsWith('https://');

  if (hasHttpsChat || hasHttpsTrades) {
    const plainTargets = [
      tradesUrl ? `Website: ${tradesUrl}` : '',
      liveChatUrl ? `Live Q&A: ${liveChatUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    return {
      html: primaryPromptHtml,
      plain: `${primaryPromptPlain}\n${plainTargets}`,
    };
  }

  const fallbackUrls = [
    tradesUrl ? `Website: ${tradesUrl}` : '',
    liveChatUrl ? `Live Q&A: ${liveChatUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    html: `${primaryPromptHtml}\n${escapeHtml(fallbackUrls)}`,
    plain: `${primaryPromptPlain}\n${fallbackUrls}`,
  };
}

export interface DispatchPayload {
  isTest?: unknown;
  alertType?: unknown;
  tradeId?: unknown;
  eventKind?: unknown;
  symbol?: unknown;
  side?: unknown;
  orderType?: unknown;
  timeframe?: unknown;
  status?: unknown;
  entryPrice?: unknown;
  stopLoss?: unknown;
  tp1?: unknown;
  tp2?: unknown;
  distanceToEntry?: unknown;
  riskPct?: unknown;
  notes?: unknown;
  snapshotUrl?: unknown;
  outcomeImageUrl?: unknown;
  movedToBreakeven?: unknown;
  includeLinks?: unknown;
  isVip?: unknown;
  resultPips?: unknown;
  partialPips?: unknown;
  floatingPips?: unknown;
  nearTpRemainingPips?: unknown;
  outcomeHint?: unknown;
  periodLabel?: unknown;
  totalClosed?: unknown;
  wins?: unknown;
  losses?: unknown;
  winRatePct?: unknown;
  netPips?: unknown;
  topPair?: unknown;
  topPairPips?: unknown;
  deskNote?: unknown;
  headline?: unknown;
  body?: unknown;
  bias?: unknown;
  channelPlatform?: unknown;
  title?: unknown;
  topic?: unknown;
  durationMinutes?: unknown;
  extraMinutes?: unknown;
  chatEvent?: unknown;
  sessionId?: unknown;
  siteUrl?: unknown;
  currency?: unknown;
  impact?: unknown;
  scheduledAt?: unknown;
  forecast?: unknown;
  previous?: unknown;
  pauseTrading?: unknown;
  includeWebsiteLink?: unknown;
  recipients?: unknown;
  category?: unknown;
  ctaLabel?: unknown;
  ctaUrl?: unknown;
  imageUrl?: unknown;
  targetChannel?: unknown;
  editExistingMessage?: unknown;
  existingMessageRefs?: unknown;
  schedulerEventId?: unknown;
  suppressWebPush?: unknown;
  memberUid?: unknown;
  displayName?: unknown;
  email?: unknown;
  telegramUsername?: unknown;
  telegramUserId?: unknown;
  telegramInviteLink?: unknown;
  reuseInviteLink?: unknown;
  approveJoinRequest?: unknown;
  declineJoinRequest?: unknown;
  durationDays?: unknown;
  expiresAtMs?: unknown;
}

function createVipRevocationTelegramClient(
  token: string,
  isExpired: boolean
): VipRevocationTelegramClient {
  const tgBase = `https://api.telegram.org/bot${encodeURIComponent(token)}`;

  const call = async <T>(
    method: string,
    payload: Record<string, unknown>
  ): Promise<TelegramApiResult<T>> => {
    try {
      const response = await fetch(`${tgBase}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(4500),
      });
      const json = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        result?: T;
        description?: string;
      };
      return {
        ok: response.ok && json.ok === true,
        result: json.result,
        description: json.description,
      };
    } catch {
      return {
        ok: false,
        description: `Telegram ${method} request failed or timed out.`,
      };
    }
  };

  return {
    getBot: () => call('getMe', {}),
    getChatMember: (chatId, userId) =>
      call('getChatMember', { chat_id: chatId, user_id: userId }),
    declineChatJoinRequest: (chatId, userId) =>
      call('declineChatJoinRequest', { chat_id: chatId, user_id: userId }),
    banChatMember: (chatId, userId) =>
      call('banChatMember', { chat_id: chatId, user_id: userId }),
    revokeChatInviteLink: (chatId, inviteLink) =>
      call('revokeChatInviteLink', {
        chat_id: chatId,
        invite_link: inviteLink,
      }),
    sendRemovalNotification: (userId) =>
      call('sendMessage', {
        chat_id: userId,
        text: isExpired
          ? '⏳ <b>FBM FOREX — VIP ACCESS EXPIRED</b>\n\nYour VIP subscription period has ended and your access to the VIP Telegram channel and website VIP setups has been removed.'
          : '🔒 <b>FBM FOREX — VIP ACCESS REVOKED</b>\n\nYour VIP membership access to the VIP Telegram channel and website VIP setups has been removed by the owner.',
        parse_mode: 'HTML',
      }),
  };
}

export async function dispatchOwnerAlerts(options: {
  ownerUser: VerifiedFirebaseUser;
  body: DispatchPayload;
  requestOriginMeta: {
    forwardedProto?: string;
    host?: string;
    protocol?: string;
  };
}): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
  const { ownerUser, body, requestOriginMeta } = options;
  const requestedAlertType = cleanStr(body.alertType, 20);
  if (requestedAlertType.toUpperCase() === 'MACRO_EVENT') {
    return {
      ok: false,
      status: 409,
      body: {
        error: 'Macro alerts must use the scheduled macro alert endpoint.',
      },
    };
  }
  const isTest = body.isTest === true || body.alertType === 'TEST';
  const rawTarget = cleanStr(body.targetChannel, 16).toUpperCase();
  const targetChannel: 'AUTO' | 'VIP_ONLY' | 'FREE_ONLY' | 'BOTH' =
    rawTarget === 'VIP_ONLY' ||
    rawTarget === 'FREE_ONLY' ||
    rawTarget === 'BOTH'
      ? rawTarget
      : 'AUTO';
  const rawAlertType = requestedAlertType || (isTest ? 'TEST' : 'TRADE');
  const alertType = [
    'TRADE',
    'DESK_POST',
    'LIVE_CHAT',
    'RECAP',
    'CAMPAIGN',
    'VIP_APPROVED',
    'VIP_REVOKE',
    'VIP_EXPIRED',
    'TEST',
  ].includes(rawAlertType)
    ? rawAlertType
    : 'TRADE';
  const canSendPublicTradeAlert =
    alertType !== 'TRADE' || typeof body.isVip === 'boolean';
  const tradeId = cleanStr(body.tradeId, 128);
  const rawTradeEventKind = cleanStr(body.eventKind, 20) || 'NEW_TRADE';
  const eventKind = [
    'NEW_TRADE',
    'TRADE_UPDATE',
    'OUTCOME_UPDATE',
    'LIMIT_FILLED',
    'NEAR_TP1',
    'NEAR_TP2',
  ].includes(rawTradeEventKind)
    ? rawTradeEventKind
    : 'NEW_TRADE';
  const editExistingTradeUpdate =
    eventKind === 'TRADE_UPDATE' && body.editExistingMessage === true;
  const isTradeUpdateReply =
    alertType === 'TRADE' && eventKind !== 'NEW_TRADE' && !editExistingTradeUpdate;

  const baseSiteUrl = resolvePublicSiteUrl({
    bodySiteUrl: body.siteUrl,
    forwardedProto: requestOriginMeta.forwardedProto,
    host: requestOriginMeta.host,
    protocol: requestOriginMeta.protocol,
  });
  const rawSessionId = cleanStr(body.sessionId, 128);
  const validSessionId = /^[a-zA-Z0-9_-]{1,128}$/.test(rawSessionId)
    ? rawSessionId
    : '';
  const liveChatUrl = baseSiteUrl
    ? validSessionId
      ? `${baseSiteUrl}/?session=${encodeURIComponent(validSessionId)}#live-chat`
      : `${baseSiteUrl}/#live-chat`
    : '';
  const tradesUrl = baseSiteUrl ? `${baseSiteUrl}/#trades` : '';

  let headline = '';
  let plainText = '';
  let htmlText = '';
  let vipHtmlText = '';
  let replyMarkup:
    | { inline_keyboard: Array<Array<{ text: string; url: string }>> }
    | undefined;
  type TradePhotoSource =
    | { kind: 'local'; filePath: string; fileName: string; mimeType: string }
    | { kind: 'buffer'; buffer: Buffer; fileName: string; mimeType: string }
    | { kind: 'remote'; url: string };
  let tradePhotoSource: TradePhotoSource | null = null;
  let publicTradePhotoSource: TradePhotoSource | null = null;
  let restrictPublicTradePhoto = false;
  let isVipTradeAlert = false;
  let vipPublicTeaserHtml = '';
  let vipPublicTeaserMarkup:
    | { inline_keyboard: Array<Array<{ text: string; url: string }>> }
    | undefined;
  let skipPublicTeaser = false;

  if (alertType === 'TEST') {
    headline = 'Telegram connection test alert';
    const utcTime =
      new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    const ownerEmail = ownerUser.email ?? OWNER_EMAIL;
    const links = buildTelegramLinksBlock({
      tradesUrl,
      liveChatUrl,
      primaryPromptHtml: liveChatUrl.startsWith('https://')
        ? `👉 <a href="${escapeHtml(liveChatUrl)}">Open fbm forex &amp; Live Q&amp;A</a>`
        : 'Open fbm forex & Live Q&A:',
      primaryPromptPlain: 'Open fbm forex & Live Q&A:',
    });

    htmlText = [
      '✅ <b>FBM FOREX — TELEGRAM ALERTS CONNECTED</b>',
      'Your automated Telegram channel pipeline is active. New trade setups, level updates, market outlook, and live Q&amp;A invitations will be delivered here with clear formatting and direct links.',
      `• <b>Verified Owner:</b> ${escapeHtml(ownerEmail)}\n• <b>Sent:</b> ${escapeHtml(utcTime)}`,
      links.html,
    ]
      .filter(Boolean)
      .join('\n\n');

    plainText = [
      'FBM FOREX — TELEGRAM ALERTS CONNECTED',
      'Your automated Telegram channel pipeline is active. New trade setups, level updates, market outlook, and live Q&A invitations will be delivered here.',
      `Verified Owner: ${ownerEmail}\nSent: ${utcTime}`,
      links.plain,
    ]
      .filter(Boolean)
      .join('\n\n');

    if (liveChatUrl.startsWith('https://')) {
      replyMarkup = {
        inline_keyboard: [
          [{ text: '🚀 Open fbm forex & Live Q&A', url: liveChatUrl }],
        ],
      };
    }
  } else if (alertType === 'DESK_POST') {
    const symbol = cleanStr(body.symbol, 20) || 'MARKET';
    const timeframe = cleanStr(body.timeframe, 10);
    const postBody = cleanStr(body.body, 1000);
    if (postBody.length < 3) {
      return {
        ok: false,
        status: 400,
        body: { error: 'Outlook notes are required.' },
      };
    }
    headline = `Market Outlook (${symbol}${timeframe ? ` · ${timeframe}` : ''}): ${postBody.slice(0, 60)}...`.slice(0, 160);
    const links = buildTelegramLinksBlock({
      tradesUrl,
      liveChatUrl,
      primaryPromptHtml: liveChatUrl.startsWith('https://')
        ? `💬 Have questions on this market outlook? <a href="${escapeHtml(
            liveChatUrl
          )}">Join the Live Q&amp;A &amp; discussion</a> on our website.`
        : 'Have questions on this market outlook? Join the Live Q&A & discussion on our website.',
      primaryPromptPlain:
        'Have questions on this market outlook? Join the Live Q&A & discussion on our website.',
    });

    htmlText = [
      '📝 <b>FBM FOREX — MARKET OUTLOOK</b>',
      `<b>Pair:</b> ${escapeHtml(symbol)}${
        timeframe ? `   •   <b>Timeframe:</b> ${escapeHtml(timeframe)}` : ''
      }`,
      escapeHtml(postBody),
      links.html,
    ]
      .filter(Boolean)
      .join('\n\n');

    plainText = [
      'FBM FOREX — MARKET OUTLOOK',
      `Pair: ${symbol}${timeframe ? ` | Timeframe: ${timeframe}` : ''}`,
      postBody,
      links.plain,
    ]
      .filter(Boolean)
      .join('\n\n');

    if (tradesUrl.startsWith('https://') && liveChatUrl.startsWith('https://')) {
      replyMarkup = {
        inline_keyboard: [
          [
            { text: '📈 Open Website', url: tradesUrl },
            { text: '💬 Join Live Q&A', url: liveChatUrl },
          ],
        ],
      };
    }

    const imageUrl = cleanStr(body.imageUrl, 500);
    if (isValidPublicHttpsUrl(imageUrl)) {
      tradePhotoSource = { kind: 'remote', url: imageUrl };
    }
  } else if (alertType === 'LIVE_CHAT') {
    const title = cleanStr(body.title, 100);
    const topic = cleanStr(body.topic, 300);
    const chatEvent = cleanStr(body.chatEvent, 16) || 'STARTED';
    const durationMinutes =
      typeof body.durationMinutes === 'number' &&
      Number.isFinite(body.durationMinutes)
        ? Math.max(1, Math.round(body.durationMinutes))
        : 20;
    const extraMinutes =
      typeof body.extraMinutes === 'number' && Number.isFinite(body.extraMinutes)
        ? Math.max(1, Math.round(body.extraMinutes))
        : 10;

    if (!title) {
      return {
        ok: false,
        status: 400,
        body: { error: 'Live Q&A title is required.' },
      };
    }

    if (chatEvent === 'EXTENDED') {
      headline = `Live Q&A Extended (+${extraMinutes}m): ${title}`.slice(0, 160);
      const links = buildTelegramLinksBlock({
        tradesUrl,
        liveChatUrl,
        primaryPromptHtml: liveChatUrl.startsWith('https://')
          ? `Still have a question or chart screenshot to share?\n👉 <a href="${escapeHtml(
              liveChatUrl
            )}">Join the Live Q&amp;A &amp; Discussion</a>`
          : 'Still have a question or chart screenshot to share? Join the Live Q&A & Discussion:',
        primaryPromptPlain:
          'Still have a question or chart screenshot to share? Join the Live Q&A & Discussion:',
      });

      htmlText = [
        `⏳ <b>FBM FOREX — LIVE Q&amp;A EXTENDED (+${extraMinutes} MIN)</b>`,
        `We have extended the current live Q&amp;A session by <b>${extraMinutes} more minutes</b> so more traders can join the discussion.`,
        [
          `• <b>Session:</b> ${escapeHtml(title)}`,
          topic ? `• <b>Focus:</b> ${escapeHtml(topic)}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        links.html,
      ]
        .filter(Boolean)
        .join('\n\n');

      plainText = [
        `FBM FOREX — LIVE Q&A EXTENDED (+${extraMinutes} MIN)`,
        `We have extended the current live Q&A session by ${extraMinutes} more minutes so more traders can join the discussion.`,
        [`Session: ${title}`, topic ? `Focus: ${topic}` : '']
          .filter(Boolean)
          .join('\n'),
        links.plain,
      ]
        .filter(Boolean)
        .join('\n\n');
    } else {
      headline = `Live Q&A Open (${durationMinutes}m): ${title}`.slice(0, 160);
      const links = buildTelegramLinksBlock({
        tradesUrl,
        liveChatUrl,
        primaryPromptHtml: liveChatUrl.startsWith('https://')
          ? `Tap below to enter the chat room, ask your questions, or upload a chart screenshot:\n👉 <a href="${escapeHtml(
              liveChatUrl
            )}">Join Live Q&amp;A &amp; Discussion</a>`
          : 'Tap below to enter the chat room, ask your questions, or upload a chart screenshot:',
        primaryPromptPlain:
          'Tap below to enter the chat room, ask your questions, or upload a chart screenshot:',
      });

      htmlText = [
        '🔴 <b>FBM FOREX — LIVE Q&amp;A IS NOW OPEN</b>',
        `We are live on the website right now for the next <b>${durationMinutes} minutes</b> answering your trading questions and reviewing market setups together.`,
        [
          `• <b>Session:</b> ${escapeHtml(title)}`,
          topic ? `• <b>Topic:</b> ${escapeHtml(topic)}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        links.html,
      ]
        .filter(Boolean)
        .join('\n\n');

      plainText = [
        'FBM FOREX — LIVE Q&A IS NOW OPEN',
        `We are live on the website right now for the next ${durationMinutes} minutes answering your trading questions and reviewing market setups together.`,
        [`Session: ${title}`, topic ? `Topic: ${topic}` : '']
          .filter(Boolean)
          .join('\n'),
        links.plain,
      ]
        .filter(Boolean)
        .join('\n\n');
    }

    if (liveChatUrl.startsWith('https://')) {
      replyMarkup = {
        inline_keyboard: [[{ text: '💬 Join Live Q&A Now', url: liveChatUrl }]],
      };
    }
  } else if (alertType === 'RECAP') {
    const periodLabel = cleanStr(body.periodLabel, 40) || 'Weekly Performance';
    const totalClosed =
      typeof body.totalClosed === 'number' && Number.isFinite(body.totalClosed)
        ? Math.max(0, Math.round(body.totalClosed))
        : 0;
    const wins =
      typeof body.wins === 'number' && Number.isFinite(body.wins)
        ? Math.max(0, Math.round(body.wins))
        : 0;
    const losses =
      typeof body.losses === 'number' && Number.isFinite(body.losses)
        ? Math.max(0, Math.round(body.losses))
        : 0;
    const winRatePct =
      typeof body.winRatePct === 'number' && Number.isFinite(body.winRatePct)
        ? body.winRatePct
        : 0;
    const netPips =
      typeof body.netPips === 'number' && Number.isFinite(body.netPips)
        ? body.netPips
        : 0;
    const topPair = cleanStr(body.topPair, 20) || undefined;
    const topPairPips =
      typeof body.topPairPips === 'number' && Number.isFinite(body.topPairPips)
        ? body.topPairPips
        : undefined;
    const deskNote = cleanStr(body.deskNote, 600) || undefined;
    const includeLinks = body.includeLinks === true;
    const trackRecordUrl = baseSiteUrl ? `${baseSiteUrl}/#track-record` : '';

    const built = buildFormattedRecapAlert({
      periodLabel,
      totalClosed,
      wins,
      losses,
      winRatePct,
      netPips,
      topPair,
      topPairPips,
      deskNote,
      includeLinks,
      trackRecordUrl: trackRecordUrl || undefined,
    });
    headline = built.headline.slice(0, 160);
    htmlText = built.htmlText;
    plainText = built.plainText;

    if (includeLinks && trackRecordUrl.startsWith('https://')) {
      replyMarkup = {
        inline_keyboard: [
          [{ text: '📈 Inspect Verified Track Record', url: trackRecordUrl }],
        ],
      };
    }
  } else if (alertType === 'CAMPAIGN') {
    const rawCategory = cleanStr(body.category, 32);
    const category: CampaignCategory =
      rawCategory === 'MOTIVATION' ||
      rawCategory === 'MARKET_NOTE' ||
      rawCategory === 'WEEKLY_RECAP'
        ? rawCategory
        : 'BROKER_RECOMMENDATION';
    const title = cleanStr(body.title, 140);
    const msgBody = cleanStr(body.body, 1500);
    const ctaLabel = cleanStr(body.ctaLabel, 48) || 'Open Link';
    const ctaUrl = cleanStr(body.ctaUrl, 500);
    const imageUrl = cleanStr(body.imageUrl, 500);

    if (title.length < 2 || msgBody.length < 5) {
      return {
        ok: false,
        status: 400,
        body: { error: 'Valid campaign message title and body are required.' },
      };
    }

    const built = buildFormattedCampaignAlert({
      category,
      title,
      body: msgBody,
      ctaLabel,
      ctaUrl,
    });
    headline = built.headline;
    htmlText = built.htmlText;
    plainText = built.plainText;

    if (isValidPublicHttpsUrl(ctaUrl)) {
      replyMarkup = {
        inline_keyboard: [[{ text: ctaLabel, url: ctaUrl }]],
      };
    }
    if (isValidPublicHttpsUrl(imageUrl)) {
      tradePhotoSource = { kind: 'remote', url: imageUrl };
    }
  } else if (
    alertType === 'VIP_APPROVED' ||
    alertType === 'VIP_REVOKE' ||
    alertType === 'VIP_EXPIRED'
  ) {
    const memberDisplayName = cleanStr(body.displayName, 60) || 'VIP Member';
    const memberHandle = cleanStr(body.telegramUsername, 60).replace(/^@+/, '');
    const durationDays =
      typeof body.durationDays === 'number' && Number.isFinite(body.durationDays)
        ? Math.max(0, Math.round(body.durationDays))
        : 0;
    const expiresAtMs =
      typeof body.expiresAtMs === 'number' && Number.isFinite(body.expiresAtMs)
        ? body.expiresAtMs
        : 0;
    const isLifetime = expiresAtMs === 0;
    const exactExpiryDate = isLifetime
      ? 'Lifetime Access (Never Expires)'
      : `${new Date(expiresAtMs).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          timeZone: 'UTC',
        })} UTC`;
    const daysText = isLifetime
      ? 'Lifetime Access'
      : durationDays > 0
      ? `${durationDays} Day${durationDays === 1 ? '' : 's'}`
      : `${Math.max(1, Math.ceil((expiresAtMs - Date.now()) / 86_400_000))} Days`;

    if (alertType === 'VIP_APPROVED') {
      headline = `VIP Access Approved: ${memberDisplayName} (${daysText})`;
      const mentionHtml = memberHandle
        ? `<b>${escapeHtml(memberDisplayName)}</b> (@${escapeHtml(memberHandle)})`
        : `<b>${escapeHtml(memberDisplayName)}</b>`;
      const mentionPlain = memberHandle
        ? `${memberDisplayName} (@${memberHandle})`
        : memberDisplayName;

      htmlText = [
        '👑 <b>FBM FOREX — WELCOME TO VIP</b>',
        `Welcome ${mentionHtml} to the official <b>FBM FOREX VIP Channel</b>!`,
        `• <b>Membership Duration:</b> ${escapeHtml(daysText)}\n• <b>Access Expires:</b> ${escapeHtml(exactExpiryDate)}`,
        tradesUrl.startsWith('https://')
          ? `Unlock full entries, Stop Loss, Take Profit levels &amp; live updates anytime on our <a href="${escapeHtml(
              tradesUrl
            )}">VIP Signal Desk</a>.`
          : 'Unlock full entries, Stop Loss, Take Profit levels & live updates anytime on the FBM FOREX website.',
      ]
        .filter(Boolean)
        .join('\n\n');

      plainText = [
        'FBM FOREX — WELCOME TO VIP',
        `Welcome ${mentionPlain} to the official FBM FOREX VIP Channel!`,
        `Membership Duration: ${daysText}\nAccess Expires: ${exactExpiryDate}`,
        'Unlock full entries, Stop Loss, Take Profit levels & live updates anytime on the FBM FOREX website.',
      ]
        .filter(Boolean)
        .join('\n\n');

      if (tradesUrl.startsWith('https://')) {
        replyMarkup = {
          inline_keyboard: [[{ text: '🔓 Open VIP Signal Desk', url: tradesUrl }]],
        };
      }
    } else {
      const reasonLabel =
        alertType === 'VIP_EXPIRED' ? 'VIP Subscription Expired' : 'VIP Access Revoked';
      headline = `${reasonLabel}: ${memberDisplayName}`;
      plainText = `${reasonLabel} for ${memberDisplayName}. Access to the VIP channel and website VIP setups has been removed.`;
      htmlText = `⏳ <b>${escapeHtml(reasonLabel)}</b>\n\nMember: <b>${escapeHtml(
        memberDisplayName
      )}</b>`;
    }
  } else {
    const resolveTradePhotoSource = async (
      rawSnapshotUrl: string,
      tradeMeta: {
        symbol: string;
        side: 'BUY' | 'SELL';
        orderType: string;
        status: string;
        timeframe: string;
        entryPrice: string;
        stopLoss: string;
        tp1: string;
        tp2: string;
        distanceToEntry: string;
        isVip: boolean;
      }
    ): Promise<
      | { kind: 'local'; filePath: string; fileName: string; mimeType: string }
      | { kind: 'buffer'; buffer: Buffer; fileName: string; mimeType: string }
      | { kind: 'remote'; url: string }
      | null
    > => {
      const trimmed = rawSnapshotUrl.trim();
      const isLegacyDefaultAsset =
        trimmed === '/assets/aistudio/IMG_9705_2749d0c3.PNG' ||
        trimmed === '/assets/aistudio/IMG_9704_c71b0ce6.PNG';
      const isDynamicCardEndpoint = trimmed.startsWith('/api/signal-card.png');

      if (!trimmed || isLegacyDefaultAsset || isDynamicCardEndpoint) {
        let cardSymbol = tradeMeta.symbol;
        let cardSide: string = tradeMeta.side;
        let cardOrderType = tradeMeta.orderType;
        let cardStatus = tradeMeta.status;
        let cardTimeframe = tradeMeta.timeframe;
        let cardDistanceToEntry = tradeMeta.distanceToEntry;
        if (isDynamicCardEndpoint) {
          try {
            const parsed = new URL(trimmed, 'http://localhost');
            cardSymbol = parsed.searchParams.get('symbol') || cardSymbol;
            cardSide = parsed.searchParams.get('side') || cardSide;
            cardOrderType = parsed.searchParams.get('orderType') || cardOrderType;
            cardStatus = parsed.searchParams.get('status') || cardStatus;
            cardTimeframe = parsed.searchParams.get('timeframe') || cardTimeframe;
            cardDistanceToEntry =
              parsed.searchParams.get('distanceToEntry') || cardDistanceToEntry;
          } catch {
            // Keep tradeMeta defaults
          }
        }
        try {
          const { buffer, fileName } = await renderSignalCardPngBuffer({
            symbol: cardSymbol,
            side: cardSide,
            orderType: cardOrderType,
            status: cardStatus,
            timeframe: cardTimeframe,
            distanceToEntry: cardDistanceToEntry,
            isVip: tradeMeta.isVip,
            ...(!tradeMeta.isVip
              ? {
                  entryPrice: tradeMeta.entryPrice,
                  stopLoss: tradeMeta.stopLoss,
                  tp1: tradeMeta.tp1,
                  tp2: tradeMeta.tp2,
                }
              : {}),
          });
          return {
            kind: 'buffer',
            buffer,
            fileName,
            mimeType: 'image/png',
          };
        } catch {
          // Fall through to static asset fallback
        }
      }

      const localMatch = trimmed.match(/^\/assets\/aistudio\/([a-zA-Z0-9._-]+)$/);
      if (localMatch) {
        const candidateName = localMatch[1];
        const resolved = resolveStaticTradeAsset(candidateName);
        if (resolved) {
          const lower = candidateName.toLowerCase();
          const mimeType =
            lower.endsWith('.jpg') || lower.endsWith('.jpeg')
              ? 'image/jpeg'
              : lower.endsWith('.webp')
              ? 'image/webp'
              : 'image/png';
          return {
            kind: 'local',
            filePath: resolved,
            fileName: candidateName,
            mimeType,
          };
        }
      }
      if (isValidPublicHttpsUrl(trimmed)) {
        return { kind: 'remote', url: trimmed };
      }
      const defaultFileName =
        tradeMeta.side === 'BUY'
          ? 'IMG_9705_2749d0c3.PNG'
          : 'IMG_9704_c71b0ce6.PNG';
      const defaultPath = resolveStaticTradeAsset(defaultFileName);
      if (defaultPath) {
        return {
          kind: 'local',
          filePath: defaultPath,
          fileName: defaultFileName,
          mimeType: 'image/png',
        };
      }
      return null;
    };

    const symbol = cleanStr(body.symbol, 20);
    const side = body.side === 'SELL' ? 'SELL' : body.side === 'BUY' ? 'BUY' : '';
    const rawOrderType = cleanStr(body.orderType, 12);
    const orderType =
      rawOrderType === 'LIMIT' ||
      rawOrderType === 'MARKET' ||
      rawOrderType === 'OFF'
        ? rawOrderType
        : 'OFF';
    const timeframe = cleanStr(body.timeframe, 8);
    const rawStatus = cleanStr(body.status, 20) || 'ACTIVE';
    const status = [
      'ACTIVE',
      'IN_PROFIT',
      'TP1_HIT',
      'CLOSED_WIN',
      'CLOSED_LOSS',
    ].includes(rawStatus)
      ? rawStatus
      : 'ACTIVE';
    const entryPrice = cleanStr(body.entryPrice, 24);
    const stopLoss = cleanStr(body.stopLoss, 24);
    const tp1 = cleanStr(body.tp1, 24);
    const tp2 = cleanStr(body.tp2, 24);
    const distanceToEntry = cleanStr(body.distanceToEntry, 32);
    const riskPct = cleanStr(body.riskPct, 16) || 'Off';
    const notes = cleanStr(body.notes, 1000);
    const snapshotUrl = cleanStr(body.snapshotUrl, 500);
    const outcomeImageUrl = cleanStr(body.outcomeImageUrl, 500);
    const movedToBreakeven = body.movedToBreakeven === true;
    const includeLinks = body.includeLinks === true;
    const isVip = body.isVip === true;
    const resultPips =
      typeof body.resultPips === 'number' && Number.isFinite(body.resultPips)
        ? body.resultPips
        : undefined;
    const partialPips =
      typeof body.partialPips === 'number' && Number.isFinite(body.partialPips)
        ? body.partialPips
        : undefined;
    const floatingPips =
      typeof body.floatingPips === 'number' && Number.isFinite(body.floatingPips)
        ? body.floatingPips
        : undefined;
    const nearTpRemainingPips =
      typeof body.nearTpRemainingPips === 'number' &&
      Number.isFinite(body.nearTpRemainingPips)
        ? body.nearTpRemainingPips
        : undefined;
    const rawOutcomeHint = cleanStr(body.outcomeHint, 20).toUpperCase();
    const outcomeHint: TradeAlertOutcomeHint | undefined =
      rawOutcomeHint === 'FULL_TP_HIT' ||
      rawOutcomeHint === 'TP2_HIT' ||
      rawOutcomeHint === 'BREAKEVEN' ||
      rawOutcomeHint === 'MANUAL_CLOSE'
        ? (rawOutcomeHint as TradeAlertOutcomeHint)
        : undefined;

    if (symbol.length < 2 || !side || !timeframe) {
      return {
        ok: false,
        status: 400,
        body: { error: 'Valid symbol, side, and timeframe are required.' },
      };
    }

    const rawExistingRefs = Array.isArray(body.existingMessageRefs)
      ? body.existingMessageRefs
      : [];
    let freeEditMsgId: number | null = null;
    let vipEditMsgId: number | null = null;
    for (const refItem of rawExistingRefs) {
      if (typeof refItem !== 'string') continue;
      const m = refItem.trim().match(/^(free|vip):(\d{1,20})$/i);
      if (!m) continue;
      const msgNum = Number(m[2]);
      if (!Number.isSafeInteger(msgNum) || msgNum <= 0) continue;
      if (m[1].toLowerCase() === 'free' && freeEditMsgId === null) {
        freeEditMsgId = msgNum;
      } else if (m[1].toLowerCase() === 'vip' && vipEditMsgId === null) {
        vipEditMsgId = msgNum;
      }
    }

    if (
      eventKind !== 'TRADE_UPDATE' &&
      (status === 'TP1_HIT' ||
        status === 'CLOSED_WIN' ||
        status === 'CLOSED_LOSS')
    ) {
      if (isValidPublicHttpsUrl(outcomeImageUrl)) {
        tradePhotoSource = { kind: 'remote', url: outcomeImageUrl };
      } else {
        try {
          const { buffer, fileName } = await renderOutcomeCardPngBuffer({
            symbol,
            side,
            orderType,
            status,
            resultPips,
            partialPips,
            ...(status === 'TP1_HIT' && !isVip && floatingPips !== undefined
              ? { floatingPips }
              : {}),
            ...(outcomeHint ? { outcomeHint } : {}),
            timeframe,
            isVip,
          });
          tradePhotoSource = {
            kind: 'buffer',
            buffer,
            fileName,
            mimeType: 'image/png',
          };
        } catch {
          tradePhotoSource = null;
        }
      }
    } else if (
      eventKind === 'NEAR_TP1' ||
      eventKind === 'NEAR_TP2' ||
      status === 'IN_PROFIT'
    ) {
      tradePhotoSource = null;
    } else if (eventKind === 'TRADE_UPDATE') {
      try {
        const { buffer, fileName } = await renderSignalCardPngBuffer({
          symbol,
          side,
          orderType,
          status,
          timeframe,
          entryPrice,
          stopLoss,
          tp1,
          tp2,
          isVip: false,
        });
        tradePhotoSource = {
          kind: 'buffer',
          buffer,
          fileName,
          mimeType: 'image/png',
        };
      } catch {
        tradePhotoSource = null;
      }
    } else {
      tradePhotoSource = await resolveTradePhotoSource(snapshotUrl, {
        symbol,
        side,
        orderType,
        status,
        timeframe,
        entryPrice,
        stopLoss,
        tp1,
        tp2,
        distanceToEntry,
        isVip,
      });
    }

    const imageClassificationIsExplicit = typeof body.isVip === 'boolean';
    restrictPublicTradePhoto = isVip || !imageClassificationIsExplicit;
    if (restrictPublicTradePhoto) {
      if (
        eventKind === 'NEAR_TP1' ||
        eventKind === 'NEAR_TP2' ||
        status === 'IN_PROFIT'
      ) {
        publicTradePhotoSource = null;
      } else {
        try {
          if (
            eventKind !== 'TRADE_UPDATE' &&
            (status === 'TP1_HIT' ||
              status === 'CLOSED_WIN' ||
              status === 'CLOSED_LOSS')
          ) {
            const { buffer, fileName } = await renderOutcomeCardPngBuffer({
              symbol,
              side,
              orderType,
              status,
              resultPips,
              partialPips,
              ...(outcomeHint ? { outcomeHint } : {}),
              timeframe,
              isVip: true,
            });
            publicTradePhotoSource = {
              kind: 'buffer',
              buffer,
              fileName,
              mimeType: 'image/png',
            };
          } else {
            const { buffer, fileName } = await renderSignalCardPngBuffer({
              symbol,
              side,
              orderType,
              status,
              timeframe,
              isVip: true,
            });
            publicTradePhotoSource = {
              kind: 'buffer',
              buffer,
              fileName,
              mimeType: 'image/png',
            };
          }
        } catch (error) {
          console.error(
            'Unable to render a safe public VIP teaser card; falling back to text-only delivery.',
            error
          );
          publicTradePhotoSource = null;
        }
      }
    } else {
      publicTradePhotoSource = tradePhotoSource;
    }

    isVipTradeAlert = isVip;
    if (isVip) {
      const teaser = buildVipPublicTeaserAlert({
        symbol,
        side,
        orderType,
        timeframe,
        status,
        eventKind,
        resultPips,
        partialPips,
        outcomeHint,
        tradesUrl,
      });
      if (teaser.skip) {
        skipPublicTeaser = true;
      } else {
        vipPublicTeaserHtml = teaser.htmlText;
      }

      if (tradesUrl.startsWith('https://')) {
        vipPublicTeaserMarkup = {
          inline_keyboard: [[{ text: '🔒 Unlock VIP Access', url: tradesUrl }]],
        };
      }
    }

    const willEditInPlace =
      editExistingTradeUpdate &&
      (freeEditMsgId !== null || vipEditMsgId !== null);

    const builtLockedOrPublic = buildFormattedTradeAlert({
      symbol,
      side,
      orderType,
      timeframe,
      status,
      eventKind,
      entryPrice,
      stopLoss,
      tp1,
      tp2,
      riskPct,
      notes,
      isVip,
      revealVipLevels: false,
      resultPips,
      partialPips,
      floatingPips,
      nearTpRemainingPips,
      movedToBreakeven,
      includeLinks: false,
      editedInPlace: willEditInPlace,
      outcomeHint,
    });
    const vipUnlockedBuilt = isVip
      ? buildFormattedTradeAlert({
          symbol,
          side,
          orderType,
          timeframe,
          status,
          eventKind,
          entryPrice,
          stopLoss,
          tp1,
          tp2,
          riskPct,
          notes,
          isVip: true,
          revealVipLevels: true,
          resultPips,
          partialPips,
          floatingPips,
          nearTpRemainingPips,
          movedToBreakeven,
          includeLinks: false,
          editedInPlace: willEditInPlace,
          outcomeHint,
        })
      : builtLockedOrPublic;

    headline = builtLockedOrPublic.headline;

    if (includeLinks) {
      const links = buildTelegramLinksBlock({
        tradesUrl,
        liveChatUrl,
        primaryPromptHtml:
          tradesUrl.startsWith('https://') && liveChatUrl.startsWith('https://')
            ? `🔗 <a href="${escapeHtml(
                tradesUrl
              )}">View Setup on Website</a>  •  <a href="${escapeHtml(
                liveChatUrl
              )}">Live Q&amp;A</a>`
            : 'View setup and Live Q&A on the website:',
        primaryPromptPlain: 'View setup and Live Q&A on the website:',
      });

      htmlText = [builtLockedOrPublic.htmlText, links.html]
        .filter(Boolean)
        .join('\n\n');
      vipHtmlText = [vipUnlockedBuilt.htmlText, links.html]
        .filter(Boolean)
        .join('\n\n');
      plainText = [vipUnlockedBuilt.plainText, links.plain]
        .filter(Boolean)
        .join('\n\n');

      if (tradesUrl.startsWith('https://') && liveChatUrl.startsWith('https://')) {
        replyMarkup = {
          inline_keyboard: [
            [
              { text: '📊 View Trade Setup', url: tradesUrl },
              { text: '💬 Join Live Q&A', url: liveChatUrl },
            ],
          ],
        };
      }
    } else {
      htmlText = builtLockedOrPublic.htmlText;
      vipHtmlText = vipUnlockedBuilt.htmlText;
      plainText = vipUnlockedBuilt.plainText;
    }
  }

  let telegramStatus: 'sent' | 'not_configured' | 'failed' | 'skipped' =
    'not_configured';
  let telegramError: string | undefined;
  let vipTelegramStatus: 'sent' | 'not_configured' | 'failed' | 'skipped' =
    'not_configured';
  let vipTelegramError: string | undefined;

  const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const tgChatId = process.env.TELEGRAM_CHAT_ID?.trim();
  const tgVipChatId = process.env.TELEGRAM_VIP_CHAT_ID?.trim() || '';
  const telegramConfigured = Boolean(tgToken && tgChatId);
  const vipTelegramConfigured = Boolean(tgToken && tgVipChatId);

  const messageRefsSet = new Set<string>();
  const originalMessageRefsByChannel = new Map<'free' | 'vip', string>();
  const tradeReplyResults: TelegramTradeDeliveryResult[] = [];
  let telegramEdited = false;
  let telegramEditRetryable = false;
  let originalMessageRefs: string[] = [];
  let originalMessageRefsPersisted: boolean | undefined;

  if ((isTradeUpdateReply || editExistingTradeUpdate) && tgToken) {
    if (!tradeId) {
      console.warn('Telegram trade update skipped: missing internal trade ID.');
    } else {
      try {
        originalMessageRefs =
          await getTelegramTradeOriginalMessageRefs(tradeId);
      } catch (error) {
        console.error(
          `Unable to load original Telegram message references for trade ${tradeId}:`,
          error
        );
        telegramError =
          'Unable to verify the original Telegram setup message. No reply was sent.';
      }
    }
  }
  const originalRefChannels = new Set(
    originalMessageRefs
      .map(parseTelegramTradeOriginalMessageRef)
      .filter((ref) => ref !== null)
      .map((ref) => ref.channel)
  );
  const hasOriginalFreeMessage = originalRefChannels.has('free');
  const hasOriginalVipMessage = originalRefChannels.has('vip');

  const isEditMode =
    alertType === 'TRADE' &&
    cleanStr(body.eventKind, 20) === 'TRADE_UPDATE' &&
    body.editExistingMessage === true;
  const rawEditRefs = Array.isArray(body.existingMessageRefs)
    ? body.existingMessageRefs
    : [];
  const firstEditRef = (
    channelKind: 'free' | 'vip'
  ): { chatId: string; messageId: number } | null => {
    const original = originalMessageRefs
      .map(parseTelegramTradeOriginalMessageRef)
      .find((ref) => ref?.channel === channelKind);
    if (original) {
      return {
        chatId: original.chatId,
        messageId: original.messageId,
      };
    }
    for (const item of rawEditRefs) {
      if (typeof item !== 'string') continue;
      const m = item.trim().match(/^(free|vip):(\d{1,20})$/i);
      if (!m || m[1].toLowerCase() !== channelKind) continue;
      const parsedId = Number(m[2]);
      if (Number.isSafeInteger(parsedId) && parsedId > 0) {
        const fallbackChatId =
          channelKind === 'free' ? tgChatId : tgVipChatId;
        if (!fallbackChatId) return null;
        return {
          chatId: fallbackChatId,
          messageId: parsedId,
        };
      }
    }
    return null;
  };
  const editMsgIdByKind = {
    free: isEditMode ? firstEditRef('free')?.messageId ?? null : null,
    vip: isEditMode ? firstEditRef('vip')?.messageId ?? null : null,
  };

  const recordMessageRef = (
    kind: 'free' | 'vip',
    res: { ok: boolean; edited?: boolean; messageIds?: number[]; chatId?: string }
  ) => {
    if (!res.ok) return;
    if (res.edited) telegramEdited = true;
    if (res.chatId) {
      if (kind === 'free') freeNumericChatId = res.chatId;
      else vipNumericChatId = res.chatId;
    }
    for (const msgId of res.messageIds ?? []) {
      if (Number.isSafeInteger(msgId) && msgId > 0) {
        messageRefsSet.add(`${kind}:${Math.trunc(msgId)}`);
      }
    }
    if (
      alertType === 'TRADE' &&
      eventKind === 'NEW_TRADE' &&
      !originalMessageRefsByChannel.has(kind)
    ) {
      const messageId = res.messageIds?.find(
        (id) => Number.isSafeInteger(id) && id > 0
      );
      if (messageId && res.chatId) {
        const encoded = encodeTelegramTradeOriginalMessageRef(
          kind,
          res.chatId,
          messageId
        );
        if (encoded) originalMessageRefsByChannel.set(kind, encoded);
      }
    }
  };

  const tryEditTelegramMessage = async (
    targetChatId: string,
    messageId: number,
    messageHtml: string,
    markup: typeof replyMarkup,
    photoSource: typeof tradePhotoSource,
    headline: string
  ): Promise<{
    ok: boolean;
    edited?: boolean;
    messageIds?: number[];
    chatId?: string;
    error?: string;
    retryable?: boolean;
  }> => {
    if (!tgToken || !targetChatId || !messageId) {
      return {
        ok: false,
        error: 'Missing Telegram credentials or existing message ID.',
        retryable: false,
      };
    }
    const base = `https://api.telegram.org/bot${encodeURIComponent(tgToken)}`;

    const callEdit = async (
      method:
        | 'editMessageCaption'
        | 'editMessageText'
        | 'editMessageMedia',
      payload: Record<string, unknown> | FormData
    ) => {
      try {
        const resp = await fetch(`${base}/${method}`, {
          method: 'POST',
          ...(payload instanceof FormData
            ? { body: payload }
            : {
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
              }),
          signal: AbortSignal.timeout(6000),
        });
        const json = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          description?: string;
          result?: { chat?: { id?: number | string } };
        };
        const desc = String(json.description || '').toLowerCase();
        if (resp.ok && json.ok) {
          return {
            ok: true as const,
            chatId:
              json.result?.chat?.id !== undefined
                ? String(json.result.chat.id)
                : undefined,
          };
        }
        if (desc.includes('message is not modified')) {
          return { ok: true as const };
        }
        return {
          ok: false as const,
          error: String(json.description || `Telegram HTTP ${resp.status}`).slice(
            0,
            180
          ),
          retryable:
            resp.status === 429 ||
            desc.includes('too many requests') ||
            desc.includes('retry after'),
          noCaption:
            desc.includes('no caption') ||
            desc.includes('there is no media') ||
            desc.includes('no text in the message'),
        };
      } catch {
        return {
          ok: false as const,
          error:
            'Telegram edit response was ambiguous after a network/timeout failure; automatic retry was stopped.',
          retryable: false,
          noCaption: false,
        };
      }
    };

    if (photoSource) {
      const mediaCaption =
        messageHtml.length <= 1024
          ? messageHtml
          : `📊 <b>${escapeHtml(headline)}</b>`;
      const media = {
        type: 'photo',
        media:
          photoSource.kind === 'remote'
            ? photoSource.url
            : 'attach://photo',
        caption: mediaCaption,
        parse_mode: 'HTML',
      };
      let payload: Record<string, unknown> | FormData;
      if (photoSource.kind === 'remote') {
        payload = {
          chat_id: targetChatId,
          message_id: messageId,
          media,
          ...(markup ? { reply_markup: markup } : {}),
        };
      } else {
        const buf =
          photoSource.kind === 'buffer'
            ? photoSource.buffer
            : fs.readFileSync(photoSource.filePath);
        payload = new FormData();
        payload.append('chat_id', targetChatId);
        payload.append('message_id', String(messageId));
        payload.append('media', JSON.stringify(media));
        if (markup) payload.append('reply_markup', JSON.stringify(markup));
        payload.append(
          'photo',
          new Blob([new Uint8Array(buf)], { type: photoSource.mimeType }),
          photoSource.fileName
        );
      }
      const mediaRes = await callEdit('editMessageMedia', payload);
      if (mediaRes.ok) {
        return {
          ok: true,
          edited: true,
          messageIds: [messageId],
          chatId: mediaRes.chatId,
        };
      }
      return {
        ok: false,
        error:
          mediaRes.error ||
          'Telegram could not replace the existing signal-card photo.',
        retryable: mediaRes.retryable === true,
      };
    }

    if (messageHtml.length <= 1024) {
      const capRes = await callEdit('editMessageCaption', {
        chat_id: targetChatId,
        message_id: messageId,
        caption: messageHtml,
        parse_mode: 'HTML',
        ...(markup ? { reply_markup: markup } : {}),
      });
      if (capRes.ok) {
        return {
          ok: true,
          edited: true,
          messageIds: [messageId],
          chatId: capRes.chatId,
        };
      }
      if (!capRes.noCaption) {
        return {
          ok: false,
          error: capRes.error || 'Telegram could not edit the existing caption.',
          retryable: capRes.retryable === true,
        };
      }
    }

    const txtRes = await callEdit('editMessageText', {
      chat_id: targetChatId,
      message_id: messageId,
      text: messageHtml,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...(markup ? { reply_markup: markup } : {}),
    });
    if (txtRes.ok) {
      return {
        ok: true,
        edited: true,
        messageIds: [messageId],
        chatId: txtRes.chatId,
      };
    }
    return {
      ok: false,
      error: txtRes.error || 'Telegram could not edit the existing text.',
      retryable: txtRes.retryable === true,
    };
  };

  const deliverToTelegramChat = async (
    targetChatId: string,
    messageHtml: string,
    photoSource: typeof tradePhotoSource,
    markup: typeof replyMarkup,
    editMessageId: number | null = null,
    replyToMessageId: number | null = null
  ): Promise<{
    ok: boolean;
    edited?: boolean;
    error?: string;
    retryable?: boolean;
    missingOriginal?: boolean;
    messageIds?: number[];
    chatId?: string;
  }> => {
    if (!tgToken || !targetChatId) {
      return { ok: false, error: 'Missing Telegram credentials' };
    }
    if (editExistingTradeUpdate && editMessageId === null) {
      return {
        ok: false,
        error:
          'Original Telegram message reference is missing or invalid; no duplicate message was sent.',
        retryable: false,
        missingOriginal: true,
      };
    }
    if (editMessageId !== null) {
      const editRes = await tryEditTelegramMessage(
        targetChatId,
        editMessageId,
        messageHtml,
        markup,
        photoSource,
        headline
      );
      if (editRes.ok) {
        return editRes;
      }
      telegramEditRetryable =
        telegramEditRetryable || editRes.retryable === true;
      return {
        ok: false,
        error:
          editRes.error ||
          'Telegram could not update the existing signal-card message.',
        retryable: editRes.retryable === true,
      };
    }

    const sendText = async (): Promise<globalThis.Response> =>
      fetch(
        `https://api.telegram.org/bot${encodeURIComponent(tgToken)}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: targetChatId,
            text: messageHtml,
            parse_mode: 'HTML',
            disable_web_page_preview: true,
            ...(markup ? { reply_markup: markup } : {}),
            ...telegramReplyFields(replyToMessageId),
          }),
          signal: AbortSignal.timeout(6000),
        }
      );

    const sendPhoto = async (
      source: NonNullable<typeof tradePhotoSource>,
      captionHtml: string,
      includeButtons: boolean
    ): Promise<globalThis.Response> => {
      const endpoint = `https://api.telegram.org/bot${encodeURIComponent(
        tgToken
      )}/sendPhoto`;
      if (source.kind === 'local' || source.kind === 'buffer') {
        const buf =
          source.kind === 'buffer'
            ? source.buffer
            : fs.readFileSync(source.filePath);
        const form = new FormData();
        form.append('chat_id', targetChatId);
        form.append('caption', captionHtml);
        form.append('parse_mode', 'HTML');
        for (const [key, value] of Object.entries(
          telegramReplyFields(replyToMessageId)
        )) {
          form.append(key, String(value));
        }
        if (includeButtons && markup) {
          form.append('reply_markup', JSON.stringify(markup));
        }
        form.append(
          'photo',
          new Blob([new Uint8Array(buf)], { type: source.mimeType }),
          source.fileName
        );
        return fetch(endpoint, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(6000),
        });
      }
      return fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: targetChatId,
          photo: source.url,
          caption: captionHtml,
          parse_mode: 'HTML',
          ...(includeButtons && markup ? { reply_markup: markup } : {}),
          ...telegramReplyFields(replyToMessageId),
        }),
        signal: AbortSignal.timeout(6000),
      });
    };

    const extractMeta = async (resp: globalThis.Response) => {
      try {
        const okJson = (await resp.json()) as {
          ok?: boolean;
          description?: string;
          result?: {
            message_id?: number;
            chat?: { id?: number | string };
          };
        };
        return {
          parsed: true,
          telegramOk: okJson.ok === true,
          description: String(okJson.description || ''),
          messageId:
            typeof okJson.result?.message_id === 'number' &&
            Number.isSafeInteger(okJson.result.message_id) &&
            okJson.result.message_id > 0
              ? okJson.result.message_id
              : undefined,
          chatId:
            okJson.result?.chat?.id !== undefined
              ? String(okJson.result.chat.id)
              : undefined,
        };
      } catch {
        return { parsed: false, telegramOk: false, description: '' };
      }
    };

    try {
      const collectedIds: number[] = [];
      let resolvedChatId: string | undefined;
      let tgResp: globalThis.Response;
      let tgMeta: Awaited<ReturnType<typeof extractMeta>>;
      if (photoSource) {
        const fitsSingleCaption = messageHtml.length <= 1024;
        const photoCaption = fitsSingleCaption
          ? messageHtml
          : `📊 <b>${escapeHtml(headline)}</b>`;
        const photoResp = await sendPhoto(
          photoSource,
          photoCaption,
          fitsSingleCaption
        );
        const photoMeta = await extractMeta(photoResp);
        const photoAccepted =
          photoResp.ok &&
          photoMeta.telegramOk &&
          typeof photoMeta.messageId === 'number' &&
          Boolean(photoMeta.chatId);
        if (photoAccepted && fitsSingleCaption) {
          tgResp = photoResp;
          tgMeta = photoMeta;
        } else if (
          photoAccepted &&
          typeof photoMeta.messageId === 'number' &&
          photoMeta.chatId
        ) {
          collectedIds.push(photoMeta.messageId);
          resolvedChatId = photoMeta.chatId;
          tgResp = await sendText();
          tgMeta = await extractMeta(tgResp);
        } else {
          const photoRejected =
            (photoMeta.parsed && photoMeta.telegramOk === false) ||
            (photoResp.status >= 400 && photoResp.status < 500);
          if (!photoRejected) {
            return {
              ok: false,
              error:
                'Telegram photo delivery outcome is unknown; no retry was attempted.',
              retryable: false,
            };
          }
          tgResp = await sendText();
          tgMeta = await extractMeta(tgResp);
        }
      } else {
        tgResp = await sendText();
        tgMeta = await extractMeta(tgResp);
      }

      if (
        tgResp.ok &&
        tgMeta.telegramOk &&
        typeof tgMeta.messageId === 'number' &&
        tgMeta.chatId
      ) {
        collectedIds.push(tgMeta.messageId);
        resolvedChatId = tgMeta.chatId;
        return {
          ok: true,
          messageIds: collectedIds,
          chatId: resolvedChatId,
        };
      }
      return {
        ok: false,
        error: (tgMeta.description || `Telegram HTTP ${tgResp.status}`).slice(
          0,
          180
        ),
        retryable:
          collectedIds.length === 0 &&
          tgResp.status === 429 &&
          tgMeta.parsed &&
          !tgMeta.telegramOk,
        ...(collectedIds.length > 0 ? { messageIds: collectedIds } : {}),
        ...(resolvedChatId ? { chatId: resolvedChatId } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message.slice(0, 180)
            : 'Network error calling Telegram API',
        retryable: false,
      };
    }
  };

  const deliverTradeAlertToChat = async (
    channel: 'free' | 'vip',
    targetChatId: string,
    messageHtml: string,
    photoSource: typeof tradePhotoSource,
    markup: typeof replyMarkup,
    editMessageId: number | null = null
  ): Promise<{
    ok: boolean;
    edited?: boolean;
    error?: string;
    retryable?: boolean;
    missingOriginal?: boolean;
    messageIds?: number[];
    chatId?: string;
  }> => {
    if (!isTradeUpdateReply) {
      if (editExistingTradeUpdate) {
        const editRef = firstEditRef(channel);
        if (!editRef) {
          return {
            ok: false,
            error:
              'Original Telegram message reference is missing or invalid; no duplicate message was sent.',
            retryable: false,
            missingOriginal: true,
          };
        }
        return deliverToTelegramChat(
          editRef.chatId,
          messageHtml,
          photoSource,
          markup,
          editRef.messageId
        );
      }
      return deliverToTelegramChat(
        targetChatId,
        messageHtml,
        photoSource,
        markup,
        editMessageId
      );
    }

    const result = await sendTelegramTradeUpdateReply(
      originalMessageRefs,
      channel,
      (original) =>
        deliverToTelegramChat(
          original.chatId,
          messageHtml,
          photoSource,
          markup,
          null,
          original.messageId
        ),
      (message) =>
        console.warn(
          `Trade ${tradeId || 'unknown'}: ${message}`
        ),
      () =>
        deliverToTelegramChat(
          targetChatId,
          messageHtml,
          photoSource,
          markup,
          editMessageId
        )
    );
    tradeReplyResults.push(result);
    return result;
  };

  let generatedVipInviteLink: string | undefined;
  let telegramKicked = false;
  let telegramWelcomeDmSent = false;
  let resolvedVipTelegramUserId = cleanStr(body.telegramUserId, 32);
  let vipRevocationResult: VipRevocationResult | undefined;
  let websiteRevoked = false;

  if (alertType === 'VIP_REVOKE' || alertType === 'VIP_EXPIRED') {
    const memberUid = cleanStr(body.memberUid, 128);
    if (!memberUid) {
      return {
        ok: false,
        status: 400,
        body: {
          ok: false,
          websiteRevoked: false,
          telegramRemoved: false,
          error: 'A VIP member account is required for revocation.',
        },
      };
    }

    try {
      vipRevocationResult = await revokeVipMembership(
        memberUid,
        vipNumericChatId || tgVipChatId || undefined,
        {
          revokeWebsiteAccess: (uid) =>
            beginVipMembershipRevocation(
              uid,
              alertType === 'VIP_EXPIRED' ? 'EXPIRED' : 'REVOKED'
            ),
          saveTelegramOutcome: saveVipMembershipRevocationOutcome,
        },
        tgToken
          ? createVipRevocationTelegramClient(
              tgToken,
              alertType === 'VIP_EXPIRED'
            )
          : undefined
      );
      websiteRevoked = vipRevocationResult.websiteRevoked;
      telegramKicked = vipRevocationResult.telegramRemoved;
      vipTelegramStatus = vipRevocationResult.telegramRemoved
        ? 'sent'
        : 'failed';
      vipTelegramError =
        vipRevocationResult.telegramRemovalError ||
        vipRevocationResult.resultPersistenceError;
      upsertVipRegistryEntry({
        uid: memberUid,
        status: alertType === 'VIP_EXPIRED' ? 'EXPIRED' : 'REVOKED',
      });
    } catch (err) {
      const status =
        err instanceof TelegramAccountLinkError ? err.statusCode : 503;
      return {
        ok: false,
        status,
        body: {
          ok: false,
          websiteRevoked: false,
          telegramRemoved: false,
          error:
            err instanceof TelegramAccountLinkError
              ? err.message
              : 'Unable to persist VIP revocation in Firestore.',
        },
      };
    }
  }

  if (
    tgToken &&
    alertType === 'VIP_APPROVED'
  ) {
    if (!tgVipChatId) {
      telegramStatus = tgChatId ? 'skipped' : 'not_configured';
      vipTelegramStatus = 'not_configured';
      vipTelegramError =
        'TELEGRAM_VIP_CHAT_ID is not configured on the server.';
    } else {
      if (!vipNumericChatId) {
        await getTelegramStatsSnapshot(false, false);
      }
      const resolvedVipChatId = vipNumericChatId || tgVipChatId;
      const tgBase = `https://api.telegram.org/bot${encodeURIComponent(tgToken)}`;
      const memberUid = cleanStr(body.memberUid, 128);
      const memberDisplayName = cleanStr(body.displayName, 60) || 'VIP Member';
      const existingInviteLink = cleanStr(body.telegramInviteLink, 200);
      let verifiedVipMember: VerifiedVipMember | null = null;
      try {
        if (memberUid) verifiedVipMember = await getVerifiedVipMember(memberUid);
      } catch {
        vipTelegramError =
          'Unable to verify the member’s linked Telegram account. Check Firebase Admin configuration.';
      }
      if (verifiedVipMember) {
        resolvedVipTelegramUserId = verifiedVipMember.telegramUserId;
      } else {
        resolvedVipTelegramUserId = '';
        vipTelegramError =
          vipTelegramError ||
          'This VIP member must connect a verified Telegram account before Telegram access can be managed.';
      }
      const cleanHandle = (verifiedVipMember?.telegramUsername || '')
        .trim()
        .replace(/^@+/, '')
        .toLowerCase();
      const durationDays =
        typeof body.durationDays === 'number' && Number.isFinite(body.durationDays)
          ? Math.max(0, Math.round(body.durationDays))
          : 0;
      const expiresAtMs = verifiedVipMember?.expiresAtMs ?? 0;
      const verifiedVipIsActive = Boolean(
        verifiedVipMember?.status === 'APPROVED' &&
          (!expiresAtMs || expiresAtMs === 0 || Date.now() < expiresAtMs)
      );

      const matchedJoinedRec = recentVipJoinedMembers.find(
        (m) =>
          Boolean(resolvedVipTelegramUserId) &&
          String(m.userId) === resolvedVipTelegramUserId
      );

      const parsedTelegramUserId = /^\d+$/.test(resolvedVipTelegramUserId)
        ? Number(resolvedVipTelegramUserId)
        : NaN;
      const numericTgUid = Number.isSafeInteger(parsedTelegramUserId)
        ? parsedTelegramUserId
        : null;
      const targetDmChatId = matchedJoinedRec?.userChatId ?? numericTgUid;

      if (alertType === 'VIP_APPROVED') {
        telegramStatus = tgChatId ? 'skipped' : 'not_configured';

        if (numericTgUid && verifiedVipIsActive) {
          try {
            const unbanRes = await fetch(`${tgBase}/unbanChatMember`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: resolvedVipChatId,
                user_id: numericTgUid,
                only_if_banned: true,
              }),
              signal: AbortSignal.timeout(4500),
            });
            const unbanJson = (await unbanRes.json().catch(() => ({}))) as {
              ok?: boolean;
              description?: string;
            };
            if (!unbanRes.ok || !unbanJson.ok) {
              vipTelegramError = String(
                unbanJson.description ||
                  `Telegram could not lift this member's channel ban (HTTP ${unbanRes.status}).`
              ).slice(0, 180);
            } else {
              try {
                const memberCheckResp = await fetch(
                  `${tgBase}/getChatMember?chat_id=${encodeURIComponent(
                    resolvedVipChatId
                  )}&user_id=${numericTgUid}`,
                  { signal: AbortSignal.timeout(4500) }
                );
                const memberCheckJson = (await memberCheckResp
                  .json()
                  .catch(() => ({}))) as {
                  ok?: boolean;
                  result?: {
                    status?: string;
                    user?: { username?: string };
                  };
                };
                if (memberCheckResp.ok && memberCheckJson.ok) {
                  const actualUsername = memberCheckJson.result?.user?.username
                    ?.trim()
                    .replace(/^@+/, '')
                    .toLowerCase();
                  if (memberCheckJson.result?.status === 'kicked') {
                    vipTelegramError =
                      'Telegram still reports this linked account as banned. Verify the Telegram ID and bot ban permissions.';
                  } else if (
                    cleanHandle &&
                    actualUsername &&
                    actualUsername !== cleanHandle
                  ) {
                    vipTelegramError =
                      'The linked Telegram ID does not match the saved username. Correct the Telegram details and reissue.';
                  }
                }
              } catch (err) {
                const checkError =
                  err instanceof Error
                    ? err.message.slice(0, 110)
                    : 'Unable to verify Telegram account status.';
                vipTelegramError = vipTelegramError
                  ? `${vipTelegramError}; ${checkError}`.slice(0, 180)
                  : `Ban removal succeeded, but Telegram could not verify the linked ID: ${checkError}`;
              }
            }
          } catch (err) {
            vipTelegramError =
              err instanceof Error
                ? `Telegram could not lift this member's channel ban: ${err.message.slice(0, 130)}`
                : "Telegram could not lift this member's channel ban.";
          }
        }

        let joinRequestApprovedNow = false;
        if (
          numericTgUid &&
          verifiedVipIsActive &&
          body.approveJoinRequest === true
        ) {
          try {
            const appRes = await fetch(`${tgBase}/approveChatJoinRequest`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: resolvedVipChatId,
                user_id: numericTgUid,
              }),
              signal: AbortSignal.timeout(4500),
            });
            const appJson = (await appRes.json().catch(() => ({}))) as {
              ok?: boolean;
              description?: string;
            };
            if (appRes.ok && appJson.ok) {
              joinRequestApprovedNow = true;
            } else if (
              appJson.description &&
              !/USER_ALREADY_PARTICIPANT|HIDE_REQUESTER_MISSING/i.test(
                appJson.description
              )
            ) {
              const requestError = String(appJson.description).slice(0, 130);
              vipTelegramError = vipTelegramError
                ? `${vipTelegramError}; ${requestError}`.slice(0, 180)
                : requestError;
            }
          } catch (err) {
            vipTelegramError =
              err instanceof Error
                ? err.message.slice(0, 180)
                : 'Unable to approve VIP join request';
          }
        }

        let canReuseInviteLink = false;
        if (
          numericTgUid &&
          verifiedVipMember &&
          verifiedVipIsActive &&
          body.reuseInviteLink === true &&
          existingInviteLink.startsWith('https://t.me/')
        ) {
          try {
            canReuseInviteLink = await isReusableVipJoinRequestLink(
              memberUid,
              verifiedVipMember.telegramUserId,
              existingInviteLink
            );
          } catch {
            canReuseInviteLink = false;
          }
        }

        if (canReuseInviteLink) {
          generatedVipInviteLink = existingInviteLink;
        } else if (numericTgUid && verifiedVipMember && verifiedVipIsActive) {
          try {
            const inviteParams = buildVipJoinRequestInviteParams(
              resolvedVipChatId,
              memberDisplayName,
              expiresAtMs
            );
            const inviteResp = await fetch(`${tgBase}/createChatInviteLink`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(inviteParams),
              signal: AbortSignal.timeout(4500),
            });
            const inviteJson = (await inviteResp.json().catch(() => ({}))) as {
              ok?: boolean;
              result?: { invite_link?: string };
              description?: string;
            };
            if (inviteResp.ok && inviteJson.ok && inviteJson.result?.invite_link) {
              generatedVipInviteLink = inviteJson.result.invite_link;
            } else {
              const inviteError = String(
                inviteJson.description ||
                  `Telegram could not create a VIP invite (HTTP ${inviteResp.status}).`
              ).slice(0, 180);
              vipTelegramError = vipTelegramError
                ? `${vipTelegramError}; ${inviteError}`.slice(0, 180)
                : inviteError;
            }
          } catch (err) {
            const inviteError =
              err instanceof Error
                ? err.message.slice(0, 140)
                : 'Unable to create VIP invite link';
            vipTelegramError = vipTelegramError
              ? `${vipTelegramError}; invite creation failed: ${inviteError}`.slice(
                  0,
                  180
                )
              : `Unable to create VIP invite link: ${inviteError}`;
          }
        } else {
          vipTelegramStatus = 'failed';
          vipTelegramError =
            vipTelegramError ||
            'An active VIP membership with a verified Telegram account is required to create an invite.';
        }

        if (generatedVipInviteLink && verifiedVipMember && numericTgUid) {
          try {
            await saveVipJoinRequestLink(
              memberUid,
              verifiedVipMember.telegramUserId,
              generatedVipInviteLink
            );
          } catch {
            const unsafeInviteLink = generatedVipInviteLink;
            generatedVipInviteLink = undefined;
            vipTelegramStatus = 'failed';
            vipTelegramError =
              'The Telegram invite could not be securely saved. Reissue it after checking the Firebase service-account configuration.';
            await fetch(`${tgBase}/revokeChatInviteLink`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: resolvedVipChatId,
                invite_link: unsafeInviteLink,
              }),
              signal: AbortSignal.timeout(4500),
            }).catch(() => null);
          }
        }

        if (
          generatedVipInviteLink &&
          existingInviteLink.startsWith('https://t.me/') &&
          existingInviteLink !== generatedVipInviteLink
        ) {
          try {
            const revokeResp = await fetch(`${tgBase}/revokeChatInviteLink`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: resolvedVipChatId,
                invite_link: existingInviteLink,
              }),
              signal: AbortSignal.timeout(4500),
            });
            const revokeJson = (await revokeResp.json().catch(() => ({}))) as {
              ok?: boolean;
              description?: string;
            };
            if (!revokeResp.ok || !revokeJson.ok) {
              const revokeError =
                revokeJson.description ||
                'Telegram could not revoke the previous invite.';
              vipTelegramError = vipTelegramError
                ? `${vipTelegramError}; ${revokeError}`.slice(0, 180)
                : `Fresh invite created, but ${revokeError}`.slice(0, 180);
            }
          } catch (err) {
            const revokeError =
              err instanceof Error
                ? err.message.slice(0, 130)
                : 'Telegram could not revoke the previous invite.';
            vipTelegramError = vipTelegramError
              ? `${vipTelegramError}; previous invite revocation failed: ${revokeError}`.slice(
                  0,
                  180
                )
              : `Fresh invite created, but previous invite revocation failed: ${revokeError}`;
          }
        }

        if (targetDmChatId && generatedVipInviteLink && verifiedVipIsActive) {
          const dmRes = await sendPrivateVipWelcomeDm({
            tgBase,
            targetChatId: targetDmChatId,
            displayName: memberDisplayName,
            username: cleanHandle || undefined,
            durationDays,
            expiresAtMs,
            inviteLink: generatedVipInviteLink,
            tradesUrl,
          });
          if (dmRes.ok) {
            telegramWelcomeDmSent = true;
            vipTelegramStatus = 'sent';
          } else {
            vipTelegramStatus = 'failed';
            vipTelegramError = vipTelegramError
              ? `${vipTelegramError}; ${dmRes.error}`.slice(0, 180)
              : dmRes.error;
          }
        } else if (vipTelegramStatus !== 'failed') {
          vipTelegramStatus = 'skipped';
        }

        if (memberUid && verifiedVipMember && verifiedVipIsActive) {
          upsertVipRegistryEntry({
            uid: memberUid,
            displayName: memberDisplayName,
            username: cleanHandle || undefined,
            userId: numericTgUid ?? undefined,
            inviteLink: generatedVipInviteLink || existingInviteLink || undefined,
            expiresAtMs,
            durationDays,
            status: 'APPROVED',
            welcomeDmSentAt: telegramWelcomeDmSent ? Date.now() : undefined,
          });
        }
        if (numericTgUid && joinRequestApprovedNow) {
          upsertVipJoinedMember({
            userId: numericTgUid,
            userChatId: targetDmChatId ?? undefined,
            username: cleanHandle || undefined,
            inviteLink: existingInviteLink || undefined,
            memberUid: memberUid || undefined,
            chatId: resolvedVipChatId,
            joinedAt: Date.now(),
            pendingJoinRequest: false,
            welcomeDmSentAt: telegramWelcomeDmSent ? Date.now() : undefined,
          });
        }
      }
    }
  }

  if (
    tgToken &&
    (tgChatId || tgVipChatId || isTradeUpdateReply) &&
    alertType !== 'VIP_APPROVED' &&
    alertType !== 'VIP_EXPIRED' &&
    alertType !== 'VIP_REVOKE'
  ) {
    const hasAnyOriginalTradeMessage =
      hasOriginalFreeMessage || hasOriginalVipMessage;
    const effectiveTargetChannel = isTradeUpdateReply && hasAnyOriginalTradeMessage
      ? hasOriginalFreeMessage && hasOriginalVipMessage
        ? 'BOTH'
        : hasOriginalVipMessage
        ? 'VIP_ONLY'
        : 'FREE_ONLY'
      : alertType === 'VIP_APPROVED'
      ? 'VIP_ONLY'
      : targetChannel;
    const hasSeparateVipChannel = Boolean(
      tgVipChatId && tgVipChatId !== tgChatId
    );
    const vipChannelBody = vipHtmlText || htmlText;

    if (effectiveTargetChannel === 'VIP_ONLY') {
      telegramStatus = tgChatId ? 'skipped' : 'not_configured';
      if (tgVipChatId || (isTradeUpdateReply && hasOriginalVipMessage)) {
        const vipRes = await deliverTradeAlertToChat(
          'vip',
          tgVipChatId,
          vipChannelBody,
          tradePhotoSource,
          replyMarkup,
          editMsgIdByKind.vip
        );
        vipTelegramStatus = vipRes.ok ? 'sent' : 'failed';
        recordMessageRef('vip', vipRes);
        if (!vipRes.ok && vipRes.error) {
          vipTelegramError = vipRes.error;
          telegramError = `VIP channel: ${vipRes.error}`;
        }
      } else {
        vipTelegramStatus = 'not_configured';
        vipTelegramError = 'TELEGRAM_VIP_CHAT_ID is not configured on the server.';
        telegramError = vipTelegramError;
      }
    } else if (effectiveTargetChannel === 'FREE_ONLY') {
      vipTelegramStatus = vipTelegramConfigured ? 'skipped' : 'not_configured';
      if (
        canSendPublicTradeAlert &&
        !skipPublicTeaser &&
        (tgChatId || (isTradeUpdateReply && hasOriginalFreeMessage))
      ) {
        const freeHtml =
          isVipTradeAlert && vipPublicTeaserHtml ? vipPublicTeaserHtml : htmlText;
        const freeMarkup =
          isVipTradeAlert && vipPublicTeaserHtml ? vipPublicTeaserMarkup : replyMarkup;
        const pubRes = await deliverTradeAlertToChat(
          'free',
          tgChatId || '',
          freeHtml,
          restrictPublicTradePhoto ? publicTradePhotoSource : tradePhotoSource,
          freeMarkup,
          editMsgIdByKind.free
        );
        telegramStatus = pubRes.ok ? 'sent' : 'failed';
        recordMessageRef('free', pubRes);
        if (!pubRes.ok && pubRes.error) {
          telegramError = pubRes.error;
        }
      } else if (!canSendPublicTradeAlert || skipPublicTeaser) {
        telegramStatus = 'skipped';
      }
    } else if (effectiveTargetChannel === 'BOTH') {
      if (
        canSendPublicTradeAlert &&
        !skipPublicTeaser &&
        (tgChatId || (isTradeUpdateReply && hasOriginalFreeMessage))
      ) {
        const freeHtml =
          isVipTradeAlert && vipPublicTeaserHtml ? vipPublicTeaserHtml : htmlText;
        const freeMarkup =
          isVipTradeAlert && vipPublicTeaserHtml ? vipPublicTeaserMarkup : replyMarkup;
        const pubRes = await deliverTradeAlertToChat(
          'free',
          tgChatId || '',
          freeHtml,
          restrictPublicTradePhoto ? publicTradePhotoSource : tradePhotoSource,
          freeMarkup,
          editMsgIdByKind.free
        );
        telegramStatus = pubRes.ok ? 'sent' : 'failed';
        recordMessageRef('free', pubRes);
        if (!pubRes.ok && pubRes.error) {
          telegramError = pubRes.error;
        }
      } else if (!canSendPublicTradeAlert || skipPublicTeaser) {
        telegramStatus = 'skipped';
      } else {
        telegramStatus = 'not_configured';
      }
      if (
        (tgVipChatId && tgVipChatId !== tgChatId) ||
        (isTradeUpdateReply && hasOriginalVipMessage)
      ) {
        const vipRes = await deliverTradeAlertToChat(
          'vip',
          tgVipChatId,
          vipChannelBody,
          tradePhotoSource,
          replyMarkup,
          editMsgIdByKind.vip
        );
        vipTelegramStatus = vipRes.ok ? 'sent' : 'failed';
        recordMessageRef('vip', vipRes);
        if (!vipRes.ok && vipRes.error) {
          vipTelegramError = vipRes.error;
          if (!telegramError) telegramError = `VIP channel: ${vipRes.error}`;
        }
      } else {
        vipTelegramStatus = vipTelegramConfigured ? 'skipped' : 'not_configured';
      }
    } else if (isVipTradeAlert && hasSeparateVipChannel) {
      const vipRes = await deliverTradeAlertToChat(
        'vip',
        tgVipChatId,
        vipChannelBody,
        tradePhotoSource,
        replyMarkup,
        editMsgIdByKind.vip
      );
      vipTelegramStatus = vipRes.ok ? 'sent' : 'failed';
      recordMessageRef('vip', vipRes);
      if (!vipRes.ok && vipRes.error) {
        vipTelegramError = vipRes.error;
        telegramError = `VIP channel: ${vipRes.error}`;
      }

      if (tgChatId && !skipPublicTeaser && vipPublicTeaserHtml) {
        const pubRes = await deliverTradeAlertToChat(
          'free',
          tgChatId || '',
          vipPublicTeaserHtml,
          restrictPublicTradePhoto ? publicTradePhotoSource : tradePhotoSource,
          vipPublicTeaserMarkup,
          editMsgIdByKind.free
        );
        telegramStatus = pubRes.ok ? 'sent' : 'failed';
        recordMessageRef('free', pubRes);
        if (!pubRes.ok && pubRes.error && !telegramError) {
          telegramError = pubRes.error;
        }
      } else {
        telegramStatus = tgChatId ? 'skipped' : vipTelegramStatus;
      }
    } else if (
      canSendPublicTradeAlert &&
      !skipPublicTeaser &&
      (tgChatId || (isTradeUpdateReply && hasOriginalFreeMessage))
    ) {
      const freeHtml =
        isVipTradeAlert && vipPublicTeaserHtml ? vipPublicTeaserHtml : htmlText;
      const freeMarkup =
        isVipTradeAlert && vipPublicTeaserHtml ? vipPublicTeaserMarkup : replyMarkup;
      const pubRes = await deliverTradeAlertToChat(
        'free',
        tgChatId || '',
        freeHtml,
        restrictPublicTradePhoto ? publicTradePhotoSource : tradePhotoSource,
        freeMarkup,
        editMsgIdByKind.free
      );
      telegramStatus = pubRes.ok ? 'sent' : 'failed';
      recordMessageRef('free', pubRes);
      if (!pubRes.ok && pubRes.error) {
        telegramError = pubRes.error;
      }
      if (alertType === 'TEST' && hasSeparateVipChannel) {
        const vipTestRes = await deliverToTelegramChat(
          tgVipChatId,
          htmlText,
          null,
          replyMarkup
        );
        vipTelegramStatus = vipTestRes.ok ? 'sent' : 'failed';
        recordMessageRef('vip', vipTestRes);
        if (!vipTestRes.ok && vipTestRes.error) {
          vipTelegramError = vipTestRes.error;
        }
      } else {
        vipTelegramStatus = vipTelegramConfigured ? 'skipped' : 'not_configured';
      }
    } else if (!canSendPublicTradeAlert || skipPublicTeaser) {
      telegramStatus = 'skipped';
    } else if (tgVipChatId || (isTradeUpdateReply && hasOriginalVipMessage)) {
      const vipRes = await deliverTradeAlertToChat(
        'vip',
        tgVipChatId,
        vipChannelBody,
        tradePhotoSource,
        replyMarkup,
        editMsgIdByKind.vip
      );
      vipTelegramStatus = vipRes.ok ? 'sent' : 'failed';
      recordMessageRef('vip', vipRes);
      if (!vipRes.ok && vipRes.error) {
        vipTelegramError = vipRes.error;
        telegramError = `VIP channel: ${vipRes.error}`;
      }
      telegramStatus = 'not_configured';
    }
  }

  const telegramOriginalMessageRefs = Array.from(
    originalMessageRefsByChannel.values()
  );
  const setupTelegramDelivered =
    telegramStatus === 'sent' || vipTelegramStatus === 'sent';
  const originalMessageRefsPersistence = (async () => {
    if (
      alertType !== 'TRADE' ||
      eventKind !== 'NEW_TRADE' ||
      !setupTelegramDelivered
    ) {
      return;
    }

    if (telegramOriginalMessageRefs.length === 0) {
      originalMessageRefsPersisted = false;
      console.error(
        `Telegram setup for trade ${tradeId || 'unknown'} was accepted without a valid original message reference.`
      );
      telegramError =
        'Telegram setup was sent, but Telegram did not return a usable original message reference.';
      return;
    }

    if (!tradeId) {
      originalMessageRefsPersisted = false;
      console.error(
        'Telegram setup messages were sent without an internal trade ID; original references were not persisted.'
      );
      telegramError =
        'Telegram setup was sent, but its original message reference could not be linked to a trade.';
      return;
    }

    try {
      await saveTelegramTradeOriginalMessageRefs(
        tradeId,
        telegramOriginalMessageRefs
      );
      originalMessageRefsPersisted = true;
    } catch (error) {
      originalMessageRefsPersisted = false;
      console.error(
        `Unable to persist original Telegram message references for trade ${tradeId}:`,
        error
      );
      telegramError =
        'Telegram setup was sent, but its original message reference could not be saved.';
    }
  })().catch((error) => {
    originalMessageRefsPersisted = false;
    console.error(
      `Unable to persist original Telegram message references for trade ${tradeId || 'unknown'}:`,
      error
    );
    telegramError =
      'Telegram setup was sent, but its original message reference could not be saved.';
  });

  let emailStatus: 'sent' | 'not_configured' | 'failed' | 'skipped' = 'skipped';
  let emailError: string | undefined;
  const emailEnabled = process.env.ENABLE_EMAIL_ALERTS === 'true';
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.ALERT_FROM_EMAIL?.trim();
  const emailConfigured = emailEnabled && Boolean(resendKey && fromEmail);

  const rawRecipients = Array.isArray(body.recipients) ? body.recipients : [];
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const recipients = emailEnabled
    ? Array.from(
        new Set(
          rawRecipients
            .filter((item): item is string => typeof item === 'string')
            .map((item) => item.trim().toLowerCase().slice(0, 160))
            .filter((item) => emailRegex.test(item))
        )
      ).slice(0, 500)
    : [];
  const emailTargetCount = emailConfigured ? (isTest ? 1 : recipients.length) : 0;

  if (emailEnabled && resendKey && fromEmail && (isTest || recipients.length > 0)) {
    try {
      const emailPayload = isTest
        ? {
            from: fromEmail,
            to: [ownerUser.email ?? OWNER_EMAIL],
            subject: `fbm forex | ${headline}`,
            text: plainText,
          }
        : {
            from: fromEmail,
            to: [fromEmail],
            bcc: recipients,
            subject: `fbm forex | ${headline}`,
            text: plainText,
          };

      const emailResp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(emailPayload),
        signal: AbortSignal.timeout(5000),
      });
      if (emailResp.ok) {
        emailStatus = 'sent';
      } else {
        emailStatus = 'failed';
        try {
          const errJson = (await emailResp.json()) as { message?: string };
          emailError = String(
            errJson.message || `Resend HTTP ${emailResp.status}`
          ).slice(0, 180);
        } catch {
          emailError = `Resend HTTP ${emailResp.status}`;
        }
      }
    } catch (err) {
      emailStatus = 'failed';
      emailError =
        err instanceof Error
          ? err.message.slice(0, 180)
          : 'Network error calling Resend API';
    }
  }

  const webPushResult =
    body.suppressWebPush === true
      ? await originalMessageRefsPersistence.then(() => ({
          status: 'skipped' as const,
          sentCount: 0,
          failedCount: 0,
        }))
      : await sendPublicWebPush(
          buildPublicWebPushEvent(body, baseSiteUrl)
        ).finally(() => originalMessageRefsPersistence);

  const telegramRetryable =
    isTradeUpdateReply
      ? canSafelyRetryTelegramTradeUpdate(tradeReplyResults)
      : editExistingTradeUpdate
        ? telegramEditRetryable
        : false;

  return {
    ok: true,
    status: 200,
    body: {
      ok: true,
      headline,
      formattedMessage: plainText,
      telegramConfigured,
      vipTelegramConfigured,
      emailConfigured,
      telegramStatus,
      vipTelegramStatus,
      emailStatus,
      telegramError,
      vipTelegramError,
      ...(isTradeUpdateReply || editExistingTradeUpdate
        ? { telegramRetryable }
        : {}),
      emailError,
      webPushStatus: webPushResult.status,
      webPushSentCount: webPushResult.sentCount,
      webPushFailedCount: webPushResult.failedCount,
      recipientCount: emailTargetCount,
      telegramEdited,
      telegramMessageRefs: Array.from(messageRefsSet),
      ...(originalMessageRefsPersisted !== undefined
        ? { telegramOriginalMessageRefsPersisted: originalMessageRefsPersisted }
        : {}),
      ...(generatedVipInviteLink ? { telegramInviteLink: generatedVipInviteLink } : {}),
      ...(telegramWelcomeDmSent ? { telegramWelcomeDmSent: true } : {}),
      ...(telegramKicked ? { telegramKicked: true } : {}),
      ...(alertType === 'VIP_REVOKE' || alertType === 'VIP_EXPIRED'
        ? {
            websiteRevoked,
            telegramRemoved: vipRevocationResult?.telegramRemoved ?? false,
            telegramRemovalStatus:
              vipRevocationResult?.telegramRemovalStatus ?? 'FAILED',
            telegramInviteRevoked:
              vipRevocationResult?.telegramInviteRevoked ?? false,
            telegramJoinRequestCleared:
              vipRevocationResult?.telegramJoinRequestCleared ?? false,
            telegramNotificationSent:
              vipRevocationResult?.notificationSent ?? false,
            telegramRevocationResultSaved:
              vipRevocationResult?.resultSaved ?? false,
            ...(vipRevocationResult?.resultPersistenceError
              ? {
                  telegramRevocationResultError:
                    vipRevocationResult.resultPersistenceError,
                }
              : {}),
            ...(vipRevocationResult?.notificationError
              ? {
                  telegramNotificationError:
                    vipRevocationResult.notificationError,
                }
              : {}),
          }
        : {}),
      ...(resolvedVipTelegramUserId
        ? { resolvedTelegramUserId: resolvedVipTelegramUserId }
        : {}),
    },
  };
}
