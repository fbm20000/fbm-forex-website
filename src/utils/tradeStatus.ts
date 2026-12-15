import type { TradeStatus } from '../types/trading';

export interface TradeProfitCheckInput {
  status: TradeStatus;
  orderType?: 'OFF' | 'MARKET' | 'LIMIT';
  isVip?: boolean;
  isUnlocked?: boolean;
  resultPips?: number;
  partialPips?: number;
}

export interface LiveProfitMetricsCheck {
  floatingPips: number;
  isLimitPending: boolean;
}

/**
 * Determines whether a trade marked IN_PROFIT is genuinely running in profit
 * based on live market pricing (when available) or recorded positive pips.
 */
export function isTradeRunningInProfit(
  trade: TradeProfitCheckInput,
  liveMetrics: LiveProfitMetricsCheck | null
): boolean {
  if (trade.status !== 'IN_PROFIT') return false;
  if (liveMetrics) {
    return !liveMetrics.isLimitPending && liveMetrics.floatingPips > 0;
  }
  const hasRecordedPips =
    trade.resultPips !== undefined || trade.partialPips !== undefined;
  if (hasRecordedPips) {
    return (trade.partialPips ?? 0) + (trade.resultPips ?? 0) > 0;
  }
  return Boolean(trade.isVip && !trade.isUnlocked);
}

export function getDisplayTradeStatus(
  trade: TradeProfitCheckInput,
  liveMetrics: LiveProfitMetricsCheck | null
): TradeStatus {
  if (trade.status === 'IN_PROFIT' && !isTradeRunningInProfit(trade, liveMetrics)) {
    return 'ACTIVE';
  }
  return trade.status;
}
