import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { initializeApp, getApps, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore, Firestore, Transaction, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { parseTelegramTradeOriginalMessageRef, TelegramTradeOriginalMessageRef } from './telegramTradeReplies.js';
import type { TelegramLinkedAccount } from '../../src/types/trading.js';
import {
  createTelegramLinkToken,
  hashTelegramLinkToken,
  getTelegramLinkTokenState,
} from './telegramLinkToken.js';
import type { VipRevocationTarget, VipRevocationOutcome } from './vipRevocation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const TELEGRAM_TRADE_REFS_CACHE_PATH = path.join(
  os.tmpdir(),
  'fbm_tg_trade_refs_cache.json'
);

function loadLocalTradeRefsCache(): Record<string, string[]> {
  try {
    if (fs.existsSync(TELEGRAM_TRADE_REFS_CACHE_PATH)) {
      const raw = fs.readFileSync(TELEGRAM_TRADE_REFS_CACHE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, string[]>;
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {}
  return {};
}

function saveLocalTradeRefsCache(cache: Record<string, string[]>): boolean {
  try {
    fs.writeFileSync(TELEGRAM_TRADE_REFS_CACHE_PATH, JSON.stringify(cache), 'utf8');
    return true;
  } catch {
    return false;
  }
}

interface FirebaseServiceAccountJson {
  project_id?: unknown;
  client_email?: unknown;
  private_key?: unknown;
}

function loadFirebaseProjectId(): string {
  const envId = process.env.FIREBASE_PROJECT_ID?.trim();
  if (envId) return envId;

  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(__dirname, '..', '..', 'firebase-applet-config.json'),
    '/var/task/firebase-applet-config.json',
  ];

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as {
        projectId?: unknown;
      };
      if (
        typeof parsed.projectId === 'string' &&
        parsed.projectId.trim()
      ) {
        return parsed.projectId.trim();
      }
    } catch {}
  }
  return '';
}

export const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

let cachedFirestore: Firestore | null = null;

function loadFirebaseDatabaseId(): string {
  const envDbId = process.env.FIREBASE_DATABASE_ID?.trim();
  if (envDbId) return envDbId;

  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(__dirname, '..', '..', 'firebase-applet-config.json'),
    '/var/task/firebase-applet-config.json',
  ];

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as {
        firestoreDatabaseId?: unknown;
      };
      if (
        typeof parsed.firestoreDatabaseId === 'string' &&
        parsed.firestoreDatabaseId.trim()
      ) {
        return parsed.firestoreDatabaseId.trim();
      }
    } catch {
    }
  }

  throw new Error(
    'SERVER_MISCONFIGURED: Firebase Firestore database ID is missing from firebase-applet-config.json.'
  );
}

export const FIREBASE_DATABASE_ID = loadFirebaseDatabaseId();

function parseServiceAccountJson(rawInput: string): FirebaseServiceAccountJson {
  const candidates: string[] = [rawInput];
  const unquoted =
    (rawInput.startsWith("'") && rawInput.endsWith("'")) ||
    (rawInput.startsWith('"') && rawInput.endsWith('"'))
      ? rawInput.slice(1, -1).trim()
      : null;
  if (unquoted) {
    candidates.push(unquoted);
    if (unquoted.includes('\\"')) {
      candidates.push(unquoted.replace(/\\"/g, '"'));
    }
  }
  if (/^[A-Za-z0-9+/=_-]+$/.test(rawInput) && rawInput.length > 40) {
    try {
      const decoded = Buffer.from(rawInput, 'base64').toString('utf8').trim();
      if (decoded.startsWith('{')) candidates.push(decoded);
    } catch {}
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (typeof parsed === 'string') {
        const inner = JSON.parse(parsed);
        if (inner && typeof inner === 'object') {
          return inner as FirebaseServiceAccountJson;
        }
      }
      if (parsed && typeof parsed === 'object') {
        return parsed as FirebaseServiceAccountJson;
      }
    } catch {}
  }

  throw new Error('SERVER_MISCONFIGURED: Firebase service account JSON is invalid.');
}

function getServiceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) {
    throw new Error(
      'SERVER_MISCONFIGURED: Set FIREBASE_SERVICE_ACCOUNT_JSON in the server environment.'
    );
  }

  const parsed = parseServiceAccountJson(raw);

  if (
    typeof parsed.project_id !== 'string' ||
    typeof parsed.client_email !== 'string' ||
    typeof parsed.private_key !== 'string'
  ) {
    throw new Error(
      'SERVER_MISCONFIGURED: Firebase service account JSON is incomplete.'
    );
  }
  if (FIREBASE_PROJECT_ID && parsed.project_id !== FIREBASE_PROJECT_ID) {
    throw new Error(
      'SERVER_MISCONFIGURED: Firebase service account belongs to a different project.'
    );
  }

  return {
    projectId: parsed.project_id,
    clientEmail: parsed.client_email,
    privateKey: parsed.private_key.replace(/\\n/g, '\n'),
  };
}

export function getFirebaseAdminApp() {
  let app = getApps().find((candidate) => candidate.name === 'fbm-telegram-link');
  if (!app) {
    const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
    if (rawServiceAccount) {
      const serviceAccount = getServiceAccount();
      app = initializeApp(
        {
          credential: cert(serviceAccount),
          projectId: serviceAccount.projectId,
        },
        'fbm-telegram-link'
      );
    } else {
      if (!FIREBASE_PROJECT_ID) {
        throw new Error(
          'SERVER_MISCONFIGURED: Firebase projectId is missing from firebase-applet-config.json.'
        );
      }
      app = initializeApp(
        {
          credential: applicationDefault(),
          projectId: FIREBASE_PROJECT_ID,
        },
        'fbm-telegram-link'
      );
    }
  }
  return app;
}

export function getFirebaseAdminFirestore(): Firestore {
  if (cachedFirestore) return cachedFirestore;

  const app = getFirebaseAdminApp();
  cachedFirestore = getFirestore(app, FIREBASE_DATABASE_ID);
  return cachedFirestore;
}

export function getFirebaseAdminAuth() {
  return getAuth(getFirebaseAdminApp());
}

export async function getFirebaseAdminAccessToken(): Promise<string> {
  const credential = getFirebaseAdminApp().options.credential;
  if (!credential) {
    throw new Error('Firebase Admin credentials are unavailable.');
  }
  const { access_token: accessToken } = await credential.getAccessToken();
  if (!accessToken) {
    throw new Error('Firebase Admin did not provide an access token.');
  }
  return accessToken;
}

export async function getTelegramTradeOriginalMessageRefs(
  tradeId: string
): Promise<string[]> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(tradeId)) {
    throw new Error('Invalid shared trade ID for Telegram message lookup.');
  }
  try {
    const snapshot = await getFirebaseAdminFirestore()
      .collection('telegramTradeMessageRefs')
      .doc(tradeId)
      .get();
    const refs = snapshot.get('originalMessageRefs');
    if (Array.isArray(refs)) {
      return refs.filter(
        (ref): ref is string => parseTelegramTradeOriginalMessageRef(ref) !== null
      );
    }
  } catch {
    // Fallback to local cache if Firebase Admin is unconfigured/unavailable
  }
  const localCache = loadLocalTradeRefsCache();
  const cachedRefs = localCache[tradeId];
  if (Array.isArray(cachedRefs)) {
    return cachedRefs.filter(
      (ref): ref is string => parseTelegramTradeOriginalMessageRef(ref) !== null
    );
  }
  return [];
}

export async function saveTelegramTradeOriginalMessageRefs(
  tradeId: string,
  refs: string[]
): Promise<void> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(tradeId)) {
    throw new Error('Invalid shared trade ID for Telegram message persistence.');
  }
  const parsedRefs = refs
    .map(parseTelegramTradeOriginalMessageRef)
    .filter((ref): ref is TelegramTradeOriginalMessageRef => ref !== null);
  if (
    refs.length < 1 ||
    refs.length > 2 ||
    parsedRefs.length !== refs.length ||
    new Set(parsedRefs.map((ref) => ref.channel)).size !== parsedRefs.length
  ) {
    throw new Error('Invalid original Telegram trade message references.');
  }

  const localCache = loadLocalTradeRefsCache();
  localCache[tradeId] = refs;
  const localSaved = saveLocalTradeRefsCache(localCache);

  try {
    await getFirebaseAdminFirestore()
      .collection('telegramTradeMessageRefs')
      .doc(tradeId)
      .set({
        tradeId,
        originalMessageRefs: refs,
        updatedAt: FieldValue.serverTimestamp(),
      });
  } catch (error) {
    if (!localSaved) {
      throw error;
    }
    console.warn(
      `Persisted original Telegram message references for ${tradeId} to local fallback cache (Firestore Admin unavailable):`,
      error instanceof Error ? error.message : error
    );
  }
}

export class TelegramAccountLinkError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
    this.name = 'TelegramAccountLinkError';
  }
}

export class TelegramLinkTokenError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
    this.name = 'TelegramLinkTokenError';
  }
}

export async function createTelegramLinkChallenge(
  firebaseUid: string
): Promise<{ token: string; expiresAtMs: number }> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(firebaseUid)) {
    throw new TelegramLinkTokenError('Invalid website account.', 400);
  }

  const { token, tokenHash, expiresAtMs } = createTelegramLinkToken();
  await getFirebaseAdminFirestore()
    .collection('telegramLinkTokens')
    .doc(tokenHash)
    .create({
      uid: firebaseUid,
      expiresAtMs,
      createdAt: FieldValue.serverTimestamp(),
    });

  return { token, expiresAtMs };
}

export interface VerifiedVipMember {
  uid: string;
  displayName: string;
  status: string;
  telegramUserId: string;
  telegramUsername?: string;
  telegramInviteLink?: string;
  telegramInviteLinkMode?: string;
  telegramWelcomeSentAt?: number;
  expiresAtMs?: number;
}

export function canApproveVipJoinRequest(
  member: VerifiedVipMember | null,
  telegramUserId: string,
  nowMs = Date.now()
): boolean {
  const expiresAtMs = member?.expiresAtMs ?? 0;
  return Boolean(
    member &&
      member.status === 'APPROVED' &&
      member.telegramInviteLinkMode === 'JOIN_REQUEST' &&
      member.telegramUserId === telegramUserId &&
      (!expiresAtMs || nowMs < expiresAtMs)
  );
}

function vipMemberFromData(
  uid: string,
  record: Record<string, unknown>
): VerifiedVipMember | null {
  if (
    record.uid !== uid ||
    typeof record.displayName !== 'string' ||
    typeof record.status !== 'string' ||
    typeof record.telegramUserId !== 'string'
  ) {
    return null;
  }
  return {
    uid,
    displayName: record.displayName,
    status: record.status,
    telegramUserId: record.telegramUserId,
    telegramUsername:
      typeof record.telegramUsername === 'string'
        ? record.telegramUsername
        : undefined,
    telegramInviteLink:
      typeof record.telegramInviteLink === 'string'
        ? record.telegramInviteLink
        : undefined,
    telegramInviteLinkMode:
      typeof record.telegramInviteLinkMode === 'string'
        ? record.telegramInviteLinkMode
        : undefined,
    telegramWelcomeSentAt:
      typeof record.telegramWelcomeSentAt === 'number'
        ? record.telegramWelcomeSentAt
        : undefined,
    expiresAtMs:
      typeof record.expiresAtMs === 'number' ? record.expiresAtMs : undefined,
  };
}

function accountFromData(
  record: Record<string, unknown>
): TelegramLinkedAccount | null {
  if (
    typeof record.telegramUserId !== 'string' ||
    typeof record.firstName !== 'string' ||
    typeof record.linkedAtMs !== 'number'
  ) {
    return null;
  }
  return {
    telegramUserId: record.telegramUserId,
    username:
      typeof record.username === 'string' ? record.username : undefined,
    firstName: record.firstName,
    lastName: typeof record.lastName === 'string' ? record.lastName : undefined,
    allowsWriteToPm: record.allowsWriteToPm === true,
    linkedAtMs: record.linkedAtMs,
  };
}

async function saveTelegramAccountLinkInTransaction(
  db: Firestore,
  transaction: Transaction,
  firebaseUid: string,
  account: TelegramLinkedAccount
): Promise<TelegramLinkedAccount> {
  const uidRef = db.collection('telegramUserLinks').doc(firebaseUid);
  const telegramRef = db
    .collection('telegramAccounts')
    .doc(account.telegramUserId);
  const vipRef = db.collection('vipMembers').doc(firebaseUid);
  const [existingTelegramLink, existingUidLink, vipMember] = await Promise.all([
    transaction.get(telegramRef),
    transaction.get(uidRef),
    transaction.get(vipRef),
  ]);

  if (
    existingTelegramLink.exists &&
    existingTelegramLink.get('uid') !== firebaseUid
  ) {
    throw new TelegramAccountLinkError(
      'This Telegram account is already linked to another website account.',
      409
    );
  }

  const existingUserId = existingUidLink.get('telegramUserId');
  if (
    existingUidLink.exists &&
    typeof existingUserId === 'string' &&
    existingUserId !== account.telegramUserId
  ) {
    throw new TelegramAccountLinkError(
      'This website account is already linked to a different Telegram account. Contact the owner to change it.',
      409
    );
  }

  const storedLinkedAt = existingUidLink.get('linkedAtMs');
  const linkedAccount = {
    ...account,
    linkedAtMs:
      typeof storedLinkedAt === 'number' ? storedLinkedAt : account.linkedAtMs,
  };
  const linkData = {
    uid: firebaseUid,
    telegramUserId: linkedAccount.telegramUserId,
    ...(linkedAccount.username ? { username: linkedAccount.username } : {}),
    firstName: linkedAccount.firstName,
    ...(linkedAccount.lastName ? { lastName: linkedAccount.lastName } : {}),
    allowsWriteToPm: linkedAccount.allowsWriteToPm,
    linkedAtMs: linkedAccount.linkedAtMs,
    updatedAt: FieldValue.serverTimestamp(),
  };

  transaction.set(uidRef, linkData);
  transaction.set(telegramRef, linkData);
  if (vipMember.exists) {
    transaction.update(vipRef, {
      telegramUserId: account.telegramUserId,
      ...(account.username
        ? { telegramUsername: `@${account.username}`.slice(0, 60) }
        : { telegramUsername: FieldValue.delete() }),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  return linkedAccount;
}

export async function getTelegramAccountLink(
  firebaseUid: string
): Promise<TelegramLinkedAccount | null> {
  const doc = await getFirebaseAdminFirestore()
    .collection('telegramUserLinks')
    .doc(firebaseUid)
    .get();
  return doc.exists ? accountFromData(doc.data() ?? {}) : null;
}

export async function consumeTelegramLinkChallenge(
  token: string,
  account: TelegramLinkedAccount,
  nowMs = Date.now()
): Promise<TelegramLinkedAccount> {
  const db = getFirebaseAdminFirestore();
  const tokenRef = db
    .collection('telegramLinkTokens')
    .doc(hashTelegramLinkToken(token));
  let linkedAccount: TelegramLinkedAccount | null = null;

  await db.runTransaction(async (transaction) => {
    const tokenDoc = await transaction.get(tokenRef);
    if (!tokenDoc.exists) {
      throw new TelegramLinkTokenError(
        'The Telegram link is invalid or expired. Generate a new link from the website.',
        410
      );
    }

    const challenge = tokenDoc.data() ?? {};
    const state = getTelegramLinkTokenState(
      challenge,
      account.telegramUserId,
      nowMs
    );
    if (state === 'invalid' || state === 'expired' || state === 'used') {
      throw new TelegramLinkTokenError(
        'The Telegram link is invalid, expired, or already used. Generate a new link from the website.',
        state === 'invalid' ? 400 : 410
      );
    }

    const firebaseUid = challenge.uid as string;
    if (state === 'replay') {
      const uidLinkRef = db.collection('telegramUserLinks').doc(firebaseUid);
      const telegramLinkRef = db
        .collection('telegramAccounts')
        .doc(account.telegramUserId);
      const [uidLink, telegramLink] = await Promise.all([
        transaction.get(uidLinkRef),
        transaction.get(telegramLinkRef),
      ]);
      const savedAccount = uidLink.exists
        ? accountFromData(uidLink.data() ?? {})
        : null;
      if (
        !savedAccount ||
        uidLink.get('uid') !== firebaseUid ||
        uidLink.get('telegramUserId') !== account.telegramUserId ||
        !telegramLink.exists ||
        telegramLink.get('uid') !== firebaseUid
      ) {
        throw new TelegramLinkTokenError(
          'The Telegram link has already been used.',
          410
        );
      }
      linkedAccount = savedAccount;
      return;
    }

    linkedAccount = await saveTelegramAccountLinkInTransaction(
      db,
      transaction,
      firebaseUid,
      account
    );
    transaction.update(tokenRef, {
      consumedAtMs: nowMs,
      consumedByTelegramUserId: account.telegramUserId,
    });
  });

  if (!linkedAccount) {
    throw new Error('Telegram account link could not be completed.');
  }
  return linkedAccount;
}

export async function getVerifiedVipMember(
  firebaseUid: string
): Promise<VerifiedVipMember | null> {
  const db = getFirebaseAdminFirestore();
  return db.runTransaction(async (transaction) => {
    const linkRef = db.collection('telegramUserLinks').doc(firebaseUid);
    const vipRef = db.collection('vipMembers').doc(firebaseUid);
    const linkDoc = await transaction.get(linkRef);
    const vipDoc = await transaction.get(vipRef);
    if (!linkDoc.exists || !vipDoc.exists) return null;

    const linkedUserId = linkDoc.get('telegramUserId');
    const member = vipMemberFromData(firebaseUid, vipDoc.data() ?? {});
    if (
      !member ||
      typeof linkedUserId !== 'string' ||
      linkedUserId !== member.telegramUserId
    ) {
      return null;
    }
    const linkedUsername = linkDoc.get('username');
    return {
      ...member,
      telegramUsername:
        typeof linkedUsername === 'string' ? `@${linkedUsername}` : undefined,
    };
  });
}

export async function beginVipMembershipRevocation(
  firebaseUid: string,
  finalStatus: 'REVOKED' | 'EXPIRED' = 'REVOKED'
): Promise<VipRevocationTarget> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(firebaseUid)) {
    throw new TelegramAccountLinkError('Invalid website account.', 400);
  }

  const db = getFirebaseAdminFirestore();
  const vipRef = db.collection('vipMembers').doc(firebaseUid);
  const linkRef = db.collection('telegramUserLinks').doc(firebaseUid);

  return db.runTransaction(async (transaction) => {
    const [vipDoc, linkDoc] = await Promise.all([
      transaction.get(vipRef),
      transaction.get(linkRef),
    ]);
    if (!vipDoc.exists) {
      throw new TelegramAccountLinkError('VIP member record not found.', 404);
    }

    const record = vipDoc.data() ?? {};
    const rawRemovalUpdatedAt = record.telegramRemovalUpdatedAt;
    const removalUpdatedAtMs =
      rawRemovalUpdatedAt &&
      typeof rawRemovalUpdatedAt === 'object' &&
      'toMillis' in rawRemovalUpdatedAt &&
      typeof rawRemovalUpdatedAt.toMillis === 'function'
        ? rawRemovalUpdatedAt.toMillis()
        : typeof rawRemovalUpdatedAt === 'number'
        ? rawRemovalUpdatedAt
        : 0;
    const removalStatus =
      record.telegramRemovalStatus === 'PENDING' ||
      record.telegramRemovalStatus === 'REMOVED' ||
      record.telegramRemovalStatus === 'FAILED'
        ? record.telegramRemovalStatus
        : undefined;
    const previousNotificationSent = record.telegramNotificationSent === true;
    const inviteRevoked = record.telegramInviteRevoked === true;
    const joinRequestCleared = record.telegramJoinRequestCleared === true;
    const alreadyProcessed =
      (removalStatus === 'PENDING' &&
        Date.now() - removalUpdatedAtMs < 120_000) ||
      (removalStatus === 'REMOVED' &&
        previousNotificationSent &&
        inviteRevoked);
    if (alreadyProcessed) {
      return {
        alreadyProcessed: true,
        removalStatus,
        previousNotificationSent,
        inviteRevoked,
        joinRequestCleared,
      };
    }

    const memberTelegramId =
      typeof record.telegramUserId === 'string'
        ? record.telegramUserId
        : undefined;
    const linkedTelegramId = linkDoc.get('telegramUserId');
    const verifiedTelegramUserId =
      record.uid === firebaseUid &&
      linkDoc.exists &&
      linkDoc.get('uid') === firebaseUid &&
      typeof linkedTelegramId === 'string' &&
      linkedTelegramId === memberTelegramId
        ? linkedTelegramId
        : undefined;
    const inviteLink =
      typeof record.telegramInviteLink === 'string' &&
      record.telegramInviteLink.startsWith('https://t.me/')
        ? record.telegramInviteLink
        : undefined;

    transaction.update(vipRef, {
      status: finalStatus,
      telegramRemovalStatus: 'PENDING',
      telegramRemovalError: FieldValue.delete(),
      telegramInviteRevoked: !inviteLink,
      telegramJoinRequestCleared: false,
      telegramRemovalUpdatedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return {
      telegramUserId: verifiedTelegramUserId,
      inviteLink,
      previousNotificationSent,
    };
  });
}

export async function saveVipMembershipRevocationOutcome(
  firebaseUid: string,
  outcome: VipRevocationOutcome
): Promise<void> {
  await getFirebaseAdminFirestore()
    .collection('vipMembers')
    .doc(firebaseUid)
    .update({
      telegramRemovalStatus: outcome.telegramRemovalStatus,
      telegramRemovalError:
        outcome.telegramRemovalError ?? FieldValue.delete(),
      telegramInviteRevoked: outcome.telegramInviteRevoked,
      telegramJoinRequestCleared: outcome.telegramJoinRequestCleared,
      telegramNotificationSent: outcome.notificationSent,
      ...(outcome.telegramInviteRevoked
        ? {
            telegramInviteLink: FieldValue.delete(),
            telegramInviteLinkMode: FieldValue.delete(),
          }
        : {}),
      ...(outcome.telegramRemovalStatus === 'REMOVED'
        ? { telegramWelcomeSentAt: FieldValue.delete() }
        : {}),
      telegramRemovalUpdatedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
}

export async function isReusableVipJoinRequestLink(
  firebaseUid: string,
  telegramUserId: string,
  inviteLink: string
): Promise<boolean> {
  const member = await getVerifiedVipMember(firebaseUid);
  return Boolean(
    member &&
      member.status === 'APPROVED' &&
      member.telegramUserId === telegramUserId &&
      member.telegramInviteLink === inviteLink &&
      member.telegramInviteLinkMode === 'JOIN_REQUEST' &&
      (!member.expiresAtMs ||
        member.expiresAtMs === 0 ||
        Date.now() < member.expiresAtMs)
  );
}

export async function saveVipJoinRequestLink(
  firebaseUid: string,
  telegramUserId: string,
  inviteLink: string
): Promise<void> {
  const db = getFirebaseAdminFirestore();
  const linkRef = db.collection('telegramUserLinks').doc(firebaseUid);
  const vipRef = db.collection('vipMembers').doc(firebaseUid);
  await db.runTransaction(async (transaction) => {
    const linkDoc = await transaction.get(linkRef);
    const vipDoc = await transaction.get(vipRef);
    const member = vipDoc.exists
      ? vipMemberFromData(firebaseUid, vipDoc.data() ?? {})
      : null;
    const linkedUserId = linkDoc.get('telegramUserId');
    if (
      !linkDoc.exists ||
      !member ||
      member.status !== 'APPROVED' ||
      linkedUserId !== telegramUserId ||
      member.telegramUserId !== telegramUserId ||
      (member.expiresAtMs && member.expiresAtMs > 0 && Date.now() >= member.expiresAtMs)
    ) {
      throw new TelegramAccountLinkError(
        'An active VIP membership with a verified Telegram account is required to create this invite.',
        409
      );
    }
    transaction.update(vipRef, {
      telegramInviteLink: inviteLink,
      telegramInviteLinkMode: 'JOIN_REQUEST',
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
}

export async function getVipMemberForJoinRequest(
  inviteLink: string
): Promise<VerifiedVipMember | null> {
  const matches = await getFirebaseAdminFirestore()
    .collection('vipMembers')
    .where('telegramInviteLink', '==', inviteLink)
    .limit(2)
    .get();
  if (matches.size !== 1) return null;

  const member = await getVerifiedVipMember(matches.docs[0].id);
  if (
    !member ||
    member.telegramInviteLink !== inviteLink ||
    member.telegramInviteLinkMode !== 'JOIN_REQUEST'
  ) {
    return null;
  }
  return member;
}

export async function markVipWelcomeSent(
  firebaseUid: string,
  telegramUserId: string,
  sentAtMs: number
): Promise<void> {
  const db = getFirebaseAdminFirestore();
  const linkRef = db.collection('telegramUserLinks').doc(firebaseUid);
  const vipRef = db.collection('vipMembers').doc(firebaseUid);
  await db.runTransaction(async (transaction) => {
    const linkDoc = await transaction.get(linkRef);
    const vipDoc = await transaction.get(vipRef);
    if (
      !linkDoc.exists ||
      !vipDoc.exists ||
      linkDoc.get('telegramUserId') !== telegramUserId ||
      vipDoc.get('telegramUserId') !== telegramUserId ||
      vipDoc.get('status') !== 'APPROVED'
    ) {
      return;
    }
    transaction.update(vipRef, {
      telegramWelcomeSentAt: sentAtMs,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
}

export async function saveTelegramAccountLink(
  firebaseUid: string,
  account: TelegramLinkedAccount
): Promise<TelegramLinkedAccount> {
  const db = getFirebaseAdminFirestore();
  await db.runTransaction(async (transaction) => {
    await saveTelegramAccountLinkInTransaction(
      db,
      transaction,
      firebaseUid,
      account
    );
  });

  return getTelegramAccountLink(firebaseUid).then((saved) => {
    if (!saved) {
      throw new Error('Telegram account link could not be read after saving.');
    }
    return saved;
  });
}
