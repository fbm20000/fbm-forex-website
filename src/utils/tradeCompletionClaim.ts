import type { TradeAlertOutcomeHint } from './telegramPreview.js';
import type { TradeStatus } from '../types/trading.js';

export function isOwnerCompletion(
  status: TradeStatus,
  outcomeHint?: TradeAlertOutcomeHint
): boolean {
  return (
    status === 'TP1_HIT' ||
    (status === 'CLOSED_WIN' &&
      (outcomeHint === 'FULL_TP_HIT' || outcomeHint === 'TP2_HIT'))
  );
}

export function canApplyOwnerCompletion(
  currentStatus: unknown,
  expectedStatus: TradeStatus,
  currentUpdatedAt: number,
  expectedUpdatedAt: number
): boolean {
  return (
    currentStatus === expectedStatus &&
    currentUpdatedAt === expectedUpdatedAt
  );
}

export interface OwnerCompletionDispatchExtra {
  outcomeHint?: TradeAlertOutcomeHint;
  floatingPips?: number;
  nearTpRemainingPips?: number;
  schedulerEventId?: string;
}

export function buildOwnerCompletionDispatchExtra(
  extra: OwnerCompletionDispatchExtra
): OwnerCompletionDispatchExtra | undefined {
  if (
    extra.outcomeHint === undefined &&
    extra.floatingPips === undefined &&
    extra.nearTpRemainingPips === undefined &&
    extra.schedulerEventId === undefined
  ) {
    return undefined;
  }
  return {
    ...(extra.outcomeHint !== undefined
      ? { outcomeHint: extra.outcomeHint }
      : {}),
    ...(extra.floatingPips !== undefined
      ? { floatingPips: extra.floatingPips }
      : {}),
    ...(extra.nearTpRemainingPips !== undefined
      ? { nearTpRemainingPips: extra.nearTpRemainingPips }
      : {}),
    ...(extra.schedulerEventId !== undefined
      ? { schedulerEventId: extra.schedulerEventId }
      : {}),
  };
}
