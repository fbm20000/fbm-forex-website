import type { TradeStatus } from '../types/trading.js';

interface CompletionSnapshot {
  exists: boolean;
  get(field: string): unknown;
}

export interface CompletionTransaction {
  get(ref: unknown): Promise<CompletionSnapshot>;
  update(ref: unknown, value: object): void;
  set(ref: unknown, value: object): void;
}

export type CompletionRunTransaction = (
  callback: (transaction: CompletionTransaction) => Promise<boolean>
) => Promise<boolean>;

export interface OwnerCompletionRefs {
  tradeRef: unknown;
  tombstoneRef: unknown;
  vipRef: unknown;
  deliveryRef: unknown;
  timelineRef: unknown;
}

export interface OwnerCompletionInput {
  tradeId: string;
  expectedStatus: TradeStatus;
  expectedUpdatedAt: number;
  isVip: boolean;
  tradeUpdate: object;
  deliveryRecord: object;
  timelineEvent: object;
  vipTimelineEvent: object;
  vipPayloadUpdate: object;
  serverTimestampValue: unknown;
  toMillis: (value: unknown) => number;
}

function isTimelineRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

export async function runOwnerCompletionTransaction(
  runTransaction: CompletionRunTransaction,
  refs: OwnerCompletionRefs,
  input: OwnerCompletionInput
): Promise<boolean> {
  return runTransaction(async (transaction) => {
    const tombstone = await transaction.get(refs.tombstoneRef);
    if (tombstone.exists) return false;

    const currentTrade = await transaction.get(refs.tradeRef);
    if (!currentTrade.exists) return false;
    const currentStatus = currentTrade.get('status');
    const currentUpdatedAt = input.toMillis(currentTrade.get('updatedAt'));
    if (
      currentStatus !== input.expectedStatus ||
      currentUpdatedAt !== input.expectedUpdatedAt
    ) {
      return false;
    }

    const currentVip = input.isVip
      ? await transaction.get(refs.vipRef)
      : null;
    if (input.isVip && !currentVip?.exists) return false;

    transaction.update(refs.tradeRef, input.tradeUpdate);
    transaction.set(refs.deliveryRef, input.deliveryRecord);

    if (input.isVip && currentVip) {
      const currentTimeline = currentVip.get('timeline');
      const vipTimeline = Array.isArray(currentTimeline)
        ? currentTimeline.filter(isTimelineRecord)
        : [];
      transaction.update(refs.vipRef, {
        ...input.vipPayloadUpdate,
        timeline: [...vipTimeline, input.vipTimelineEvent].slice(-30),
        updatedAt: input.serverTimestampValue,
      });
    } else {
      transaction.set(refs.timelineRef, input.timelineEvent);
    }
    return true;
  });
}
