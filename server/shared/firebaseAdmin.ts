import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import type { Firestore } from 'firebase-admin/firestore';
import { FIREBASE_PROJECT_ID } from './auth.js';
import type { TelegramLinkedAccount } from '../../src/types/trading.js';

interface FirebaseServiceAccountJson {
  project_id?: unknown;
  client_email?: unknown;
  private_key?: unknown;
}

let cachedFirestore: Firestore | null = null;

function getServiceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) {
    throw new Error(
      'SERVER_MISCONFIGURED: Set FIREBASE_SERVICE_ACCOUNT_JSON in the server environment.'
    );
  }

  let parsed: FirebaseServiceAccountJson;
  try {
    parsed = JSON.parse(raw) as FirebaseServiceAccountJson;
  } catch {
    throw new Error('SERVER_MISCONFIGURED: Firebase service account JSON is invalid.');
  }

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

export function getFirebaseAdminFirestore(): Firestore {
  if (cachedFirestore) return cachedFirestore;

  let app = getApps().find((candidate) => candidate.name === 'fbm-telegram-link');
  if (!app) {
    const serviceAccount = getServiceAccount();
    app = initializeApp(
      {
        credential: cert(serviceAccount),
        projectId: serviceAccount.projectId,
      },
      'fbm-telegram-link'
    );
  }
  cachedFirestore = getFirestore(app);
  return cachedFirestore;
}

export class TelegramAccountLinkError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = 'TelegramAccountLinkError';
  }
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

export async function getTelegramAccountLink(
  firebaseUid: string
): Promise<TelegramLinkedAccount | null> {
  const doc = await getFirebaseAdminFirestore()
    .collection('telegramUserLinks')
    .doc(firebaseUid)
    .get();
  return doc.exists ? accountFromData(doc.data() ?? {}) : null;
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
  const uidRef = db.collection('telegramUserLinks').doc(firebaseUid);
  const telegramRef = db
    .collection('telegramAccounts')
    .doc(account.telegramUserId);
  const vipRef = db.collection('vipMembers').doc(firebaseUid);

  await db.runTransaction(async (transaction) => {
    const existingTelegramLink = await transaction.get(telegramRef);
    const existingUidLink = await transaction.get(uidRef);
    const vipMember = await transaction.get(vipRef);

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
    const linkedAtMs =
      typeof storedLinkedAt === 'number' ? storedLinkedAt : account.linkedAtMs;
    const linkedAccount = { ...account, linkedAtMs };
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
  });

  return getTelegramAccountLink(firebaseUid).then((saved) => {
    if (!saved) {
      throw new Error('Telegram account link could not be read after saving.');
    }
    return saved;
  });
}
