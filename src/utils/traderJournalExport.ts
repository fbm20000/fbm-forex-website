import type { TraderJournalEntry } from '../types/trading.js';

function csvTextCell(value: string | undefined): string {
  const text = value ?? '';
  const protectedText = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${protectedText.replace(/"/g, '""')}"`;
}

function csvNumberCell(value: number | undefined): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? String(value)
    : '';
}

export function buildTraderJournalCsv(entries: TraderJournalEntry[]): string {
  const rows = [
    ['Pair', 'Side', 'Timeframe', 'Outcome', 'Personal Pips', 'Lot Size', 'Note', 'Last Updated']
      .map(csvTextCell)
      .join(','),
    ...entries
      .filter((entry) => entry.taken || entry.bookmarked)
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .map((entry) =>
        [
          csvTextCell(entry.symbol),
          csvTextCell(entry.side),
          csvTextCell(entry.timeframe),
          csvTextCell(entry.outcome),
          csvNumberCell(entry.personalPips),
          csvTextCell(entry.lotSize),
          csvTextCell(entry.note),
          csvTextCell(
            Number.isFinite(entry.updatedAt)
              ? new Date(entry.updatedAt).toISOString()
              : ''
          ),
        ].join(',')
      ),
  ];
  return `\uFEFF${rows.join('\r\n')}`;
}
