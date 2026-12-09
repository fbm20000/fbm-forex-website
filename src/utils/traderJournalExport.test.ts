import assert from 'node:assert/strict';
import test from 'node:test';
import type { TraderJournalEntry } from '../types/trading.js';
import { buildTraderJournalCsv } from './traderJournalExport.js';

const journalEntry: TraderJournalEntry = {
  uid: 'user',
  tradeId: 'trade',
  symbol: '=IMPORT("remote")',
  side: 'BUY',
  timeframe: '1H',
  bookmarked: true,
  taken: true,
  outcome: 'WIN',
  personalPips: 12.5,
  lotSize: '0.10',
  note: 'target, "hit"',
  createdAt: 1,
  updatedAt: 1_800_000_000_000,
};

test('exports journal notes safely as quoted CSV and excludes untracked entries', () => {
  const csv = buildTraderJournalCsv([
    journalEntry,
    { ...journalEntry, tradeId: 'unused', bookmarked: false, taken: false },
  ]);
  assert.match(csv, /"'=IMPORT\(""remote""\)"/);
  assert.match(csv, /"target, ""hit"""/);
  assert.equal(csv.split('\r\n').length, 2);
  assert.ok(csv.startsWith('\uFEFF'));
});
