export const VIP_LOCKED_TRADE_VALUE = 'VIP_LOCKED';

export const VIP_MASKED_TRADE_NOTES =
  'VIP members only — request VIP access or sign in with an approved VIP account to view exact entry, stop-loss, and take-profit levels.';

export function hasExplicitTradeClassification(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

export function isSafePublicSharedTradeProjection(
  data: Record<string, unknown>
): boolean {
  if (data.isVip === false) return true;
  if (data.isVip !== true) return false;

  return (
    data.entryPrice === VIP_LOCKED_TRADE_VALUE &&
    data.stopLoss === VIP_LOCKED_TRADE_VALUE &&
    data.tp1 === VIP_LOCKED_TRADE_VALUE &&
    data.tp2 === VIP_LOCKED_TRADE_VALUE &&
    data.notes === VIP_MASKED_TRADE_NOTES &&
    data.snapshotUrl === null &&
    data.outcomeImageUrl === null
  );
}

export function maskVipTradeFieldsForPublic(trade: {
  tp1?: string;
  tp2?: string;
}) {
  return {
    entryPrice: VIP_LOCKED_TRADE_VALUE,
    stopLoss: VIP_LOCKED_TRADE_VALUE,
    tp1: trade.tp1 ? VIP_LOCKED_TRADE_VALUE : undefined,
    tp2: trade.tp2 ? VIP_LOCKED_TRADE_VALUE : undefined,
    notes: VIP_MASKED_TRADE_NOTES,
    snapshotUrl: undefined,
    outcomeImageUrl: undefined,
  };
}
