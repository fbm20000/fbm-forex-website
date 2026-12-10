import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMacroEventAlertMessage } from './macroAlert.js';
import { parseForexFactoryDateTimeUtc } from './calendar.js';
import { parseGhanaDateTimeInput } from '../../src/utils/economicCalendar.js';

const event = {
  currency: 'USD',
  impact: 'HIGH',
  title: 'Core CPI <monthly>',
  scheduledAt: '2026-12-09T21:30:00.000Z',
  forecast: '0.3%',
  previous: '0.2%',
  pauseTrading: true,
  includeWebsiteLink: false,
  websiteUrl: 'https://fbmforex.app',
};

test('builds a scheduled macro alert with Ghana time and risk context', () => {
  const alert = buildMacroEventAlertMessage(event);

  assert.match(alert.htmlText, /Core CPI &lt;monthly&gt;/);
  assert.match(alert.plainText, /Scheduled release: 9 Dec 2026, 9:30 PM Ghana time/);
  assert.match(alert.plainText, /USD pairs and XAUUSD \(Gold\)/);
  assert.match(alert.plainText, /Risk reminder:/);
  assert.match(alert.plainText, /Signals paused near release/);
  assert.doesNotMatch(alert.plainText, /Forecast:|Previous:/);
  assert.doesNotMatch(alert.plainText, /Live Q&A|wide spreads|Please prepare/);
  assert.equal(alert.replyMarkup, undefined);
});

test('adds a website button only when enabled and the URL is HTTPS', () => {
  const withLink = buildMacroEventAlertMessage({
    ...event,
    includeWebsiteLink: true,
  });
  const unsafeLink = buildMacroEventAlertMessage({
    ...event,
    includeWebsiteLink: true,
    websiteUrl: 'javascript:alert(1)',
  });

  assert.deepEqual(withLink.replyMarkup?.inline_keyboard[0][0], {
    text: 'Open Website',
    url: 'https://fbmforex.app/',
  });
  assert.equal(unsafeLink.replyMarkup, undefined);
});

test('converts ForexFactory Eastern times across daylight-saving transitions', () => {
  assert.equal(
    parseForexFactoryDateTimeUtc('03-09-2026', '8:30am'),
    '2026-03-09T12:30:00.000Z'
  );
  assert.equal(
    parseForexFactoryDateTimeUtc('11-02-2026', '8:30am'),
    '2026-11-02T13:30:00.000Z'
  );
  assert.equal(
    parseForexFactoryDateTimeUtc('03-08-2026', '2:30am'),
    null
  );
});

test('treats admin calendar input as Ghana time, independent of browser timezone', () => {
  assert.equal(
    parseGhanaDateTimeInput('2026-12-10T09:30'),
    '2026-12-10T09:30:00.000Z'
  );
  assert.equal(parseGhanaDateTimeInput('2026-02-30T09:30'), null);
});
