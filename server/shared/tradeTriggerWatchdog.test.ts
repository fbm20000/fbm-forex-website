import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  TradeTriggerDeliveryStatus,
  TradeTriggerSchedulerStatus,
} from '../../src/types/trading.js';
import {
  getTradeTriggerWatchdogNotificationRetryAt,
  getTradeTriggerWatchdogNotificationKey,
  observeTradeTriggerHealth,
} from './tradeTriggerWatchdog.js';
import {
  countRecentTradeTriggerDeliveryFailures,
  getRecentTradeTriggerDeliveryFailureQueryBounds,
} from './tradeTriggerScheduler.js';

function schedulerStatus(
  overrides: Partial<TradeTriggerSchedulerStatus> = {}
): TradeTriggerSchedulerStatus {
  return {
    lastRunAt: 1_000,
    scannedTrades: 1,
    freshQuotes: 1,
    staleQuotes: 0,
    queuedTriggers: 0,
    deliveries: [],
    ...overrides,
  };
}

function failedDelivery(
  eventId: string,
  lastAttemptAt: number
): TradeTriggerDeliveryStatus {
  return {
    eventId,
    tradeId: `trade-${eventId}`,
    symbol: 'EUR/USD',
    trigger: 'SL_HIT',
    status: 'FAILED',
    attempts: 1,
    retryable: false,
    createdAt: lastAttemptAt,
    lastAttemptAt,
  };
}

test('requires three distinct scheduler runs before alerting on quote failures', () => {
  let state = observeTradeTriggerHealth(
    schedulerStatus({ lastRunAt: 1_000 }),
    {},
    1_000
  );
  assert.equal(state.consecutiveQuoteFailures, 0);

  state = observeTradeTriggerHealth(
    schedulerStatus({ lastRunAt: 2_000, freshQuotes: 0, staleQuotes: 1 }),
    state,
    2_000
  );
  assert.deepEqual(state.currentIssues, []);

  const unchangedRun = observeTradeTriggerHealth(
    schedulerStatus({ lastRunAt: 2_000, freshQuotes: 0, staleQuotes: 1 }),
    state,
    3_000
  );
  assert.equal(unchangedRun.consecutiveQuoteFailures, 1);

  state = observeTradeTriggerHealth(
    schedulerStatus({ lastRunAt: 3_000, freshQuotes: 0, staleQuotes: 1 }),
    unchangedRun,
    3_000
  );
  state = observeTradeTriggerHealth(
    schedulerStatus({ lastRunAt: 4_000, freshQuotes: 0, staleQuotes: 1 }),
    state,
    4_000
  );

  assert.equal(state.consecutiveQuoteFailures, 3);
  assert.deepEqual(state.currentIssues, ['QUOTE_FAILURES']);
});

test('alerts after three consecutive scheduler errors and clears the counter on recovery', () => {
  let state = observeTradeTriggerHealth(
    schedulerStatus({ lastRunAt: 1_000, scannedTrades: 0 }),
    {},
    1_000
  );
  for (const lastRunAt of [2_000, 3_000]) {
    state = observeTradeTriggerHealth(
      schedulerStatus({
        lastRunAt,
        scannedTrades: 0,
        lastError: 'scheduler failed',
      }),
      state,
      lastRunAt
    );
    assert.deepEqual(state.currentIssues, []);
  }
  state = observeTradeTriggerHealth(
    schedulerStatus({
      lastRunAt: 4_000,
      scannedTrades: 0,
      lastError: 'scheduler failed',
    }),
    state,
    4_000
  );
  assert.deepEqual(state.currentIssues, ['SCHEDULER_ERRORS']);

  state = observeTradeTriggerHealth(
    schedulerStatus({ lastRunAt: 5_000, scannedTrades: 0 }),
    state,
    5_000
  );
  assert.equal(state.consecutiveSchedulerFailures, 0);
  assert.deepEqual(state.currentIssues, []);
});

test('detects a missing heartbeat after three minutes, including when no run was recorded', () => {
  const noHeartbeat = observeTradeTriggerHealth(
    schedulerStatus({ lastRunAt: undefined, scannedTrades: 0 }),
    { firstCheckedAt: 0 },
    180_001
  );
  assert.deepEqual(noHeartbeat.currentIssues, ['HEARTBEAT_STALE']);

  const staleHeartbeat = observeTradeTriggerHealth(
    schedulerStatus({ lastRunAt: 1_000, scannedTrades: 0 }),
    {},
    181_001
  );
  assert.deepEqual(staleHeartbeat.currentIssues, ['HEARTBEAT_STALE']);
});

test('alerts only after three distinct recent delivery failures', () => {
  const now = 1_000_000;
  const twoFailures = schedulerStatus({
    lastRunAt: now,
    deliveries: [
      failedDelivery('event-1', now - 1_000),
      failedDelivery('event-2', now - 2_000),
    ],
  });
  assert.deepEqual(
    observeTradeTriggerHealth(twoFailures, {}, now).currentIssues,
    []
  );

  const repeatedFailure = schedulerStatus({
    lastRunAt: now,
    deliveries: [
      failedDelivery('event-1', now - 1_000),
      failedDelivery('event-2', now - 2_000),
      failedDelivery('event-3', now - 3_000),
    ],
  });
  assert.deepEqual(
    observeTradeTriggerHealth(repeatedFailure, {}, now).currentIssues,
    ['DELIVERY_FAILURES']
  );
});

test('counts recent failures beyond 20 records, including older records retried recently', () => {
  const now = 1_000_000;
  const recentDeliveries = Array.from({ length: 25 }, (_, index) => ({
    ...failedDelivery(`recent-success-${index}`, now - 1_000),
    status: 'SENT',
  }));
  const retriedOlderDeliveries = Array.from({ length: 3 }, (_, index) => ({
    ...failedDelivery(`older-retry-${index}`, now - 2_000),
    createdAt: now - 24 * 60 * 60_000,
  }));
  const deliveries = [...recentDeliveries, ...retriedOlderDeliveries];

  assert.equal(deliveries.length, 28);
  assert.equal(countRecentTradeTriggerDeliveryFailures(deliveries, now), 3);

  const bounds = getRecentTradeTriggerDeliveryFailureQueryBounds(now);
  assert.equal(bounds.lastAttemptAtFrom, now - 10 * 60_000);
  assert.equal(bounds.lastAttemptAtThrough, now + 60_000);
  assert.ok(bounds.statuses.includes('FAILED'));

  const status = schedulerStatus({ lastRunAt: now, deliveries: [] });
  assert.deepEqual(
    observeTradeTriggerHealth(status, {}, now, 3).currentIssues,
    ['DELIVERY_FAILURES']
  );
});

test('uses one notification key for an incident and one recovery notice', () => {
  assert.equal(
    getTradeTriggerWatchdogNotificationKey('HEARTBEAT_STALE', ''),
    'ISSUE'
  );
  assert.equal(
    getTradeTriggerWatchdogNotificationKey(
      'HEARTBEAT_STALE|QUOTE_FAILURES',
      'HEARTBEAT_STALE'
    ),
    'ISSUE'
  );
  assert.equal(
    getTradeTriggerWatchdogNotificationKey('', 'HEARTBEAT_STALE'),
    'RECOVERED:HEARTBEAT_STALE'
  );
  assert.equal(getTradeTriggerWatchdogNotificationKey('', ''), '');
});

test('only schedules retries for explicitly retryable Telegram failures', () => {
  assert.equal(
    getTradeTriggerWatchdogNotificationRetryAt(
      { status: 'FAILED', retryable: false },
      1_000
    ),
    undefined
  );
  assert.equal(
    getTradeTriggerWatchdogNotificationRetryAt(
      { status: 'FAILED', retryable: true, retryAfterMs: 1_000 },
      1_000
    ),
    301_000
  );
  assert.equal(
    getTradeTriggerWatchdogNotificationRetryAt(
      { status: 'UNKNOWN', retryable: false },
      1_000
    ),
    undefined
  );
});
