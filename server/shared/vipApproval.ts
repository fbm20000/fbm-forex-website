export interface VipJoinRequestInviteParams {
  chat_id: string;
  name: string;
  creates_join_request: true;
  expire_date?: number;
}

export function buildVipJoinRequestInviteParams(
  chatId: string,
  displayName: string,
  expiresAtMs: number,
  nowMs = Date.now()
): VipJoinRequestInviteParams {
  const params: VipJoinRequestInviteParams = {
    chat_id: chatId,
    name: `VIP · ${displayName}`.slice(0, 32),
    creates_join_request: true,
  };
  const maxInviteLifetimeMs = 366 * 24 * 60 * 60 * 1000;
  if (
    expiresAtMs > nowMs &&
    expiresAtMs <= nowMs + maxInviteLifetimeMs
  ) {
    params.expire_date = Math.floor(expiresAtMs / 1000);
  }
  return params;
}
