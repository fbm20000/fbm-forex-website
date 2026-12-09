import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMacroEventAlertMessage } from './macroAlert.js';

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

test('builds a concise macro alert with forecast, previous, and Ghana time', () => {
  const alert = buildMacroEventAlertMessage(event);

  assert.match(alert.htmlText, /Core CPI &lt;monthly&gt;/);
  assert.match(alert.plainText, /Forecast: 0\.3% · Previous: 0\.2%/);
  assert.match(alert.plainText, /9 Dec 2026, 9:30 PM Ghana time/);
  assert.match(alert.plainText, /Signals paused near release/);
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
