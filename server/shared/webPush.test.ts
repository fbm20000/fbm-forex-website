import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_ALERT_PREFERENCES } from '../../src/utils/alertPreferences.js';
import {
  buildPublicWebPushEvent,
  isAllowedWebPushEndpoint,
  shouldSendWebPush,
  webPushSubscriptionId,
} from './webPush.js';

test('creates generic notifications only for public trade and Q&A alerts', () => {
  const tradeEvent = buildPublicWebPushEvent(
    {
      alertType: 'TRADE',
      eventKind: 'NEW_TRADE',
      symbol: 'EURUSD',
    },
    'https://fbmforex.app'
  );
  assert.deepEqual(tradeEvent, {
    kind: 'TRADE',
    title: 'New setup: EURUSD',
    detail: 'A new public trade setup is available.',
    href: 'https://fbmforex.app/#trades',
    symbol: 'EURUSD',
  });

  const vipEvent = buildPublicWebPushEvent(
    { alertType: 'TRADE', eventKind: 'NEW_TRADE', symbol: 'XAUUSD', isVip: true },
    'https://fbmforex.app'
  );
  const privateChannelEvent = buildPublicWebPushEvent(
    { alertType: 'DESK_POST', targetChannel: 'VIP_ONLY' },
    'https://fbmforex.app'
  );
  assert.equal(vipEvent, null);
  assert.equal(privateChannelEvent, null);
});

test('respects disabled categories, symbol filters, and quiet hours', () => {
  const event = buildPublicWebPushEvent(
    { alertType: 'TRADE', eventKind: 'NEW_TRADE', symbol: 'EURUSD' },
    'https://fbmforex.app'
  );
  assert.ok(event);
  assert.equal(
    shouldSendWebPush(
      event,
      { ...DEFAULT_ALERT_PREFERENCES, tradeAlerts: false },
      'UTC'
    ),
    false
  );
  assert.equal(
    shouldSendWebPush(
      event,
      { ...DEFAULT_ALERT_PREFERENCES, symbols: ['GBPUSD'] },
      'UTC'
    ),
    false
  );
  assert.equal(
    shouldSendWebPush(
      event,
      {
        ...DEFAULT_ALERT_PREFERENCES,
        quietHoursEnabled: true,
        quietHoursStart: '22:00',
        quietHoursEnd: '07:00',
      },
      'UTC',
      new Date('2026-12-09T23:00:00Z')
    ),
    false
  );
});

test('restricts subscription endpoints to recognized HTTPS push services', () => {
  assert.equal(
    isAllowedWebPushEndpoint('https://fcm.googleapis.com/fcm/send/subscription'),
    true
  );
  assert.equal(
    isAllowedWebPushEndpoint('https://web.push.apple.com/subscription'),
    true
  );
  assert.equal(isAllowedWebPushEndpoint('https://localhost/private'), false);
  assert.equal(isAllowedWebPushEndpoint('http://fcm.googleapis.com/send'), false);
});

test('subscription document IDs are stable hashes, not raw endpoints', () => {
  const endpoint = 'https://fcm.googleapis.com/fcm/send/private-token';
  const id = webPushSubscriptionId(endpoint);
  assert.equal(id, webPushSubscriptionId(endpoint));
  assert.notEqual(id, endpoint);
  assert.match(id, /^[a-f0-9]{64}$/);
});
