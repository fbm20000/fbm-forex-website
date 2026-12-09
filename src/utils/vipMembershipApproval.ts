export interface VipApprovalDocumentFields {
  expiresAtMs: number;
  telegramUsername?: string;
  telegramUserId?: string;
}

export function buildVipApprovalDocumentUpdate<TDeleteField>(
  fields: VipApprovalDocumentFields,
  deleteFieldValue: TDeleteField
) {
  return {
    status: 'APPROVED' as const,
    expiresAtMs: fields.expiresAtMs,
    ...(fields.telegramUsername
      ? { telegramUsername: fields.telegramUsername }
      : {}),
    ...(fields.telegramUserId ? { telegramUserId: fields.telegramUserId } : {}),
    telegramRemovalStatus: deleteFieldValue,
    telegramRemovalError: deleteFieldValue,
    telegramInviteRevoked: deleteFieldValue,
    telegramJoinRequestCleared: deleteFieldValue,
    telegramNotificationSent: deleteFieldValue,
    telegramRemovalUpdatedAt: deleteFieldValue,
    renewalRequestedAt: deleteFieldValue,
  };
}

export interface VipApprovalDispatchFields {
  memberUid: string;
  displayName: string;
  email?: string;
  telegramUsername?: string;
  telegramUserId?: string;
  telegramInviteLink?: string;
  durationDays: number;
  expiresAtMs: number;
}

export function buildVipApprovalDispatchPayload(
  fields: VipApprovalDispatchFields
) {
  return {
    alertType: 'VIP_APPROVED' as const,
    ...fields,
    reuseInviteLink: false as const,
    approveJoinRequest: true as const,
    targetChannel: 'VIP_ONLY' as const,
  };
}
