import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  MacroAlertDeliveryStatus,
  MacroAlertDestination,
  MacroAlertDeliveryMode,
  MacroAlertSettings,
} from '../../src/types/trading.js';
import {
  macroDeliveryDocumentId,
  mergeScheduledMacroEvents,
  processMacroEventDeliveries,
  type MacroDestinationConfig,
  type MacroDeliveryStore,
  type MacroEvent,
  type TelegramSendResult,
} from './macroAlertScheduler.js';

const now = Date.parse('2026-12-10T12:00:00.000Z');

const event: MacroEvent = {
  id: 'auto_us_cpi_1',
  currency: 'USD',
  impact: 'HIGH',
  title: 'US CPI',
  scheduledAt: new Date(now).toISOString(),
  pauseTrading: false,
  updatedAt: now,
  source: 'AUTO',
};

const enabledSettings: MacroAlertSettings = {
  enabled: true,
  destinations: { PUBLIC: true, VIP_1: true, VIP_2: true },
};

const destinations: MacroDestinationConfig[] = [
  { destination: 'PUBLIC', chatId: '-1001', configured: true },
  { destination: 'VIP_1', chatId: '-1002', configured: true },
  { destination: 'VIP_2', chatId: '-1003', configured: true },
];

interface MemoryDelivery {
  status: MacroAlertDeliveryStatus;
  deliveryMode: MacroAlertDeliveryMode;
  attempts: number;
  retryable: boolean;
  retryAt?: number;
  leaseUntil?: number;
}

class MemoryMacroDeliveryStore implements MacroDeliveryStore {
  readonly deliveries = new Map<string, MemoryDelivery>();

  async get(id: string) {
    const delivery = this.deliveries.get(id);
    return delivery ? { ...delivery } : null;
  }

  async claim(input: {
    deliveryId: string;
    event: MacroEvent;
    destination: MacroAlertDestination;
    deliveryMode: MacroAlertDeliveryMode;
    now: number;
    manualRetry: boolean;
  }) {
    const previous = this.deliveries.get(input.deliveryId);
    if (
      previous?.status === 'SENT' ||
      previous?.status === 'UNKNOWN' ||
      previous?.status === 'SKIPPED'
    ) {
      return { claimed: false, attempts: previous.attempts };
    }
    if (previous?.status === 'SENDING') {
      if ((previous.leaseUntil || 0) > input.now) {
        return { claimed: false, attempts: previous.attempts };
      }
      this.deliveries.set(input.deliveryId, {
        ...previous,
        status: 'UNKNOWN',
        retryable: false,
      });
      return { claimed: false, attempts: previous.attempts };
    }
    if (previous && !previous.retryable) {
      return { claimed: false, attempts: previous.attempts };
    }
    if (
      previous?.retryAt &&
      previous.retryAt > input.now &&
      !input.manualRetry
    ) {
      return { claimed: false, attempts: previous.attempts };
    }
    const attempts = (previous?.attempts || 0) + 1;
    this.deliveries.set(input.deliveryId, {
      status: 'SENDING',
      deliveryMode: input.deliveryMode,
      attempts,
      retryable: false,
      leaseUntil: input.now + 120_000,
    });
    return { claimed: true, attempts };
  }

  async block(input: {
    deliveryId: string;
    event: MacroEvent;
    destination: MacroAlertDestination;
    deliveryMode: MacroAlertDeliveryMode;
    now: number;
    error: string;
  }) {
    const previous = this.deliveries.get(input.deliveryId);
    if (
      previous &&
      ['SENT', 'UNKNOWN', 'SKIPPED', 'SENDING'].includes(previous.status)
    ) {
      return;
    }
    this.deliveries.set(input.deliveryId, {
      status: 'BLOCKED',
      deliveryMode: input.deliveryMode,
      attempts: previous?.attempts || 0,
      retryable: true,
    });
  }

  async finish(input: {
    deliveryId: string;
    event: MacroEvent;
    destination: MacroAlertDestination;
    now: number;
    attempts: number;
    result: TelegramSendResult;
  }) {
    const previous = this.deliveries.get(input.deliveryId);
    const retryable =
      input.result.status === 'FAILED' &&
      input.result.retryable &&
      input.attempts < 5;
    this.deliveries.set(input.deliveryId, {
      status: input.result.status,
      deliveryMode: previous?.deliveryMode ?? 'AUTOMATIC',
      attempts: input.attempts,
      retryable,
      ...(retryable
        ? { retryAt: input.now + (input.result.retryAfterMs || 30_000) }
        : {}),
    });
  }
}

function createSender(
  send: (chatId: string, message: string) => Promise<TelegramSendResult>
) {
  const calls: Array<{ chatId: string; message: string }> = [];
  return {
    calls,
    sender: async (chatId: string, message: string) => {
      calls.push({ chatId, message });
      return send(chatId, message);
    },
  };
}

test('only triggers at or after the scheduled time and sends to all destinations once', async () => {
  const store = new MemoryMacroDeliveryStore();
  const sent = createSender(async () => ({ status: 'SENT', retryable: false }));

  await processMacroEventDeliveries({
    event,
    settings: enabledSettings,
    destinations,
    store,
    now: now - 1,
    sender: sent.sender,
  });
  assert.equal(sent.calls.length, 0);

  await processMacroEventDeliveries({
    event,
    settings: enabledSettings,
    destinations,
    store,
    now,
    sender: sent.sender,
  });
  await processMacroEventDeliveries({
    event,
    settings: enabledSettings,
    destinations,
    store,
    now: now + 1,
    sender: sent.sender,
  });
  await processMacroEventDeliveries({
    event,
    settings: enabledSettings,
    deliveryMode: 'MANUAL',
    destinations,
    store,
    now: now + 2,
    sender: sent.sender,
  });

  assert.deepEqual(
    sent.calls.map((call) => call.chatId).sort(),
    ['-1001', '-1002', '-1003']
  );
  assert.match(sent.calls[0].message, /Risk reminder:/);
  assert.equal(
    [...store.deliveries.values()].filter((delivery) => delivery.status === 'SENT')
      .length,
    3
  );
});

test('automatic OFF blocks scheduler sends while manual send remains independent', async () => {
  const disabledSettings: MacroAlertSettings = {
    enabled: false,
    destinations: { PUBLIC: true, VIP_1: true, VIP_2: true },
  };
  const store = new MemoryMacroDeliveryStore();
  const sender = createSender(async () => ({
    status: 'SENT',
    retryable: false,
  }));
  const upcomingEvent = {
    ...event,
    scheduledAt: new Date(now + 60 * 60_000).toISOString(),
  };

  const automaticResult = await processMacroEventDeliveries({
    event: { ...event, scheduledAt: new Date(now - 1).toISOString() },
    settings: disabledSettings,
    deliveryMode: 'AUTOMATIC',
    destinations,
    store,
    now,
    sender: sender.sender,
  });
  assert.deepEqual(automaticResult, { attempted: 0, sent: 0 });
  assert.equal(sender.calls.length, 0);

  const manualResult = await processMacroEventDeliveries({
    event: upcomingEvent,
    settings: disabledSettings,
    deliveryMode: 'MANUAL',
    destinations,
    store,
    now,
    sender: sender.sender,
    manualRetry: true,
  });
  assert.deepEqual(manualResult, { attempted: 3, sent: 3 });
  assert.equal(disabledSettings.enabled, false);

  await processMacroEventDeliveries({
    event: upcomingEvent,
    settings: enabledSettings,
    deliveryMode: 'AUTOMATIC',
    destinations,
    store,
    now: Date.parse(upcomingEvent.scheduledAt),
    sender: sender.sender,
  });
  assert.equal(sender.calls.length, 3);
  assert.ok(
    [...store.deliveries.values()].every(
      (delivery) => delivery.deliveryMode === 'MANUAL'
    )
  );
});

test('retries explicit Telegram failures but does not retry unknown send outcomes', async () => {
  const retryStore = new MemoryMacroDeliveryStore();
  const calls = new Map<string, number>();
  const retrySender = createSender(async (chatId) => {
    const count = (calls.get(chatId) || 0) + 1;
    calls.set(chatId, count);
    return chatId === '-1001' && count === 1
      ? {
          status: 'FAILED',
          retryable: true,
          retryAfterMs: 30_000,
          error: 'Telegram rate limited the request.',
        }
      : { status: 'SENT', retryable: false };
  });

  await processMacroEventDeliveries({
    event,
    settings: enabledSettings,
    destinations,
    store: retryStore,
    now,
    sender: retrySender.sender,
  });
  await processMacroEventDeliveries({
    event,
    settings: enabledSettings,
    destinations,
    store: retryStore,
    now: now + 30_000,
    sender: retrySender.sender,
  });
  assert.equal(calls.get('-1001'), 2);
  assert.equal(retrySender.calls.length, 4);

  const unknownStore = new MemoryMacroDeliveryStore();
  const unknownSender = createSender(async () => ({
    status: 'UNKNOWN',
    retryable: false,
    error: 'Timed out before outcome was known.',
  }));
  const oneDestination = [destinations[0]];
  await processMacroEventDeliveries({
    event,
    settings: enabledSettings,
    destinations: oneDestination,
    store: unknownStore,
    now,
    sender: unknownSender.sender,
  });
  await processMacroEventDeliveries({
    event,
    settings: enabledSettings,
    destinations: oneDestination,
    store: unknownStore,
    now: now + 30_000,
    sender: unknownSender.sender,
  });
  assert.equal(unknownSender.calls.length, 1);
  assert.equal(
    [...unknownStore.deliveries.values()][0].status,
    'UNKNOWN'
  );
});

test('allows an owner retry before the automatic retry delay expires', async () => {
  const store = new MemoryMacroDeliveryStore();
  let attempts = 0;
  const sender = createSender(async () => {
    attempts += 1;
    return attempts === 1
      ? {
          status: 'FAILED',
          retryable: true,
          retryAfterMs: 300_000,
          error: 'Telegram is temporarily unavailable.',
        }
      : { status: 'SENT', retryable: false };
  });

  await processMacroEventDeliveries({
    event,
    settings: enabledSettings,
    destinations: [destinations[0]],
    store,
    now,
    sender: sender.sender,
  });
  await processMacroEventDeliveries({
    event,
    settings: enabledSettings,
    destinations: [destinations[0]],
    store,
    now: now + 1_000,
    sender: sender.sender,
    manualRetry: true,
  });

  assert.equal(sender.calls.length, 2);
  assert.equal(
    [...store.deliveries.values()][0].status,
    'SENT'
  );
});

test('does not re-send after restart and marks expired in-flight sends uncertain', async () => {
  const store = new MemoryMacroDeliveryStore();
  const firstSender = createSender(async () => ({ status: 'SENT', retryable: false }));
  await processMacroEventDeliveries({
    event,
    settings: enabledSettings,
    destinations: [destinations[0]],
    store,
    now,
    sender: firstSender.sender,
  });

  const restartedSender = createSender(async () => ({
    status: 'SENT',
    retryable: false,
  }));
  await processMacroEventDeliveries({
    event,
    settings: enabledSettings,
    destinations: [destinations[0]],
    store,
    now: now + 60_000,
    sender: restartedSender.sender,
  });
  assert.equal(restartedSender.calls.length, 0);

  const inFlightStore = new MemoryMacroDeliveryStore();
  inFlightStore.deliveries.set(
    macroDeliveryDocumentId(event.id, 'PUBLIC'),
    {
    status: 'SENDING',
    deliveryMode: 'AUTOMATIC',
    attempts: 1,
    retryable: false,
    leaseUntil: now - 1,
    }
  );
  const expiredSender = createSender(async () => ({
    status: 'SENT',
    retryable: false,
  }));
  await processMacroEventDeliveries({
    event,
    settings: enabledSettings,
    destinations: [destinations[0]],
    store: inFlightStore,
    now: now + 6 * 60_000,
    sender: expiredSender.sender,
  });
  assert.equal(expiredSender.calls.length, 0);
});

test('prevents duplicate destination chat IDs and skips stale events', async () => {
  const store = new MemoryMacroDeliveryStore();
  const sender = createSender(async () => ({ status: 'SENT', retryable: false }));
  const duplicated = [
    destinations[0],
    destinations[1],
    { ...destinations[2], chatId: destinations[0].chatId },
  ];
  await processMacroEventDeliveries({
    event,
    settings: enabledSettings,
    destinations: duplicated,
    store,
    now,
    sender: sender.sender,
  });
  assert.equal(sender.calls.length, 2);

  const staleSender = createSender(async () => ({
    status: 'SENT',
    retryable: false,
  }));
  await processMacroEventDeliveries({
    event: { ...event, scheduledAt: new Date(now - 6 * 60_000).toISOString() },
    settings: enabledSettings,
    destinations,
    store: new MemoryMacroDeliveryStore(),
    now,
    sender: staleSender.sender,
  });
  assert.equal(staleSender.calls.length, 0);
});

test('merges event updates and omits cancelled or explicitly disabled events', () => {
  const updated = {
    ...event,
    id: 'auto_override',
    title: 'US CPI',
    scheduledAt: new Date(now + 20 * 60_000).toISOString(),
    notifyTelegram: false,
    source: 'OWNER' as const,
  };
  const merged = mergeScheduledMacroEvents(
    [{ ...event, id: 'auto_provider_id' }],
    [updated]
  );
  assert.equal(merged.length, 0);
  const manualVisibleDisabledEvent = mergeScheduledMacroEvents(
    [{ ...event, id: 'auto_provider_id' }],
    [updated],
    true
  );
  assert.equal(manualVisibleDisabledEvent.length, 1);
  assert.equal(manualVisibleDisabledEvent[0].notifyTelegram, false);

  const rescheduled = mergeScheduledMacroEvents(
    [{ ...event, id: 'auto_provider_id' }],
    [{ ...updated, notifyTelegram: true }]
  );
  assert.equal(rescheduled.length, 1);
  assert.equal(rescheduled[0].id, 'auto_override');
  assert.equal(rescheduled[0].scheduledAt, updated.scheduledAt);
  assert.equal(
    mergeScheduledMacroEvents([], [{ ...updated, id: 'auto_orphan' }]).length,
    0
  );
});
