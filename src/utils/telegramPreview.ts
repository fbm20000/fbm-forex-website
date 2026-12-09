export function escapeTelegramHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface TradeAlertFormatInput {
  symbol: string;
  side: string;
  orderType?: string;
  timeframe: string;
  status: string;
  eventKind: string;
  entryPrice: string;
  stopLoss: string;
  tp1?: string;
  tp2?: string;
  riskPct?: string;
  notes?: string;
  isVip?: boolean;
  revealVipLevels?: boolean;
  resultPips?: number;
  partialPips?: number;
  floatingPips?: number;
  nearTpRemainingPips?: number;
  movedToBreakeven?: boolean;
  includeLinks?: boolean;
  editedInPlace?: boolean;
  tradesUrl?: string;
  liveChatUrl?: string;
}

export function buildFormattedTradeAlert(input: TradeAlertFormatInput): {
  headline: string;
  plainText: string;
  htmlText: string;
} {
  const directionEmoji = input.side === 'BUY' ? '🟢' : '🔴';
  const orderType = input.orderType || 'OFF';
  const sideLabel =
    orderType === 'LIMIT'
      ? `${input.side} Limit`
      : orderType === 'MARKET'
      ? `${input.side} Market`
      : input.side;
  const riskPct = input.riskPct || 'Off';
  const tp1 = (input.tp1 || '').trim();
  const tp2 = (input.tp2 || '').trim();
  const notes = (input.notes || '').trim();
  const hasPartial =
    typeof input.partialPips === 'number' &&
    Number.isFinite(input.partialPips) &&
    input.partialPips !== 0;
  const hasResult =
    typeof input.resultPips === 'number' && Number.isFinite(input.resultPips);
  const totalSettledPips =
    (hasPartial ? input.partialPips! : 0) + (hasResult ? input.resultPips! : 0);
  const unlockVipLevels = Boolean(input.revealVipLevels);
  const isNearTp1 = input.eventKind === 'NEAR_TP1';
  const isNearTp2 = input.eventKind === 'NEAR_TP2';

  let headline = '';
  let plainText = '';
  let htmlText = '';

  if (isNearTp1 || isNearTp2) {
    const vipPrefix = input.isVip ? '[VIP] ' : '';
    const vipTag = input.isVip ? 'VIP ' : '';
    const targetNum = isNearTp2 ? 'TP2' : 'TP1';
    const targetPrice = isNearTp2 ? tp2 : tp1;
    const showTargetPrice =
      Boolean(targetPrice) && (!input.isVip || unlockVipLevels);
    const runPips =
      typeof input.floatingPips === 'number' && Number.isFinite(input.floatingPips)
        ? input.floatingPips
        : hasResult
        ? input.resultPips!
        : undefined;
    const remPips =
      typeof input.nearTpRemainingPips === 'number' &&
      Number.isFinite(input.nearTpRemainingPips)
        ? Math.max(0, input.nearTpRemainingPips)
        : undefined;

    const badge = isNearTp2 ? '🚀' : '🔥';
    const statusTitle = `APPROACHING ${targetNum}`;
    const runningStr =
      runPips !== undefined && runPips > 0
        ? ` (+${runPips.toFixed(1)} pips in profit)`
        : '';
    const remStr =
      remPips !== undefined ? `${remPips.toFixed(1)} pips away from ` : 'close to ';
    const priceSuffix = showTargetPrice ? ` (${targetPrice})` : '';

    const statusSentencePlain = `Our ${sideLabel} on ${input.symbol} (${input.timeframe}) is ${remStr}${targetNum}${priceSuffix}${runningStr}.`;
    const statusSentenceHtml = `Our ${directionEmoji} <b>${escapeTelegramHtml(
      sideLabel
    )}</b> on <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(
      input.timeframe
    )}) is ${escapeTelegramHtml(remStr)}<b>${targetNum}${
      showTargetPrice ? ` (<code>${escapeTelegramHtml(targetPrice!)}</code>)` : ''
    }</b>${
      runPips !== undefined && runPips > 0
        ? ` (<b>+${escapeTelegramHtml(runPips.toFixed(1))} pips</b> in profit)`
        : ''
    }.`;

    headline = `${vipPrefix}${statusTitle}: ${sideLabel} ${input.symbol} (${input.timeframe})`;

    const htmlSections = [
      `${badge} <b>FBM FOREX — ${vipTag}${statusTitle}</b>`,
      statusSentenceHtml,
      showTargetPrice && input.movedToBreakeven
        ? '🛡 Stop Loss is protected at breakeven.'
        : '',
      notes ? `📝 <b>Analyst Notes:</b>\n${escapeTelegramHtml(notes)}` : '',
    ].filter(Boolean);

    const plainSections = [
      `FBM FOREX — ${vipTag}${statusTitle}`,
      statusSentencePlain,
      showTargetPrice && input.movedToBreakeven
        ? 'Stop Loss is protected at breakeven.'
        : '',
      notes ? `Analyst Notes:\n${notes}` : '',
    ].filter(Boolean);

    htmlText = htmlSections.join('\n\n');
    plainText = plainSections.join('\n\n');
  } else if (
    input.eventKind !== 'TRADE_UPDATE' &&
    (input.status === 'IN_PROFIT' ||
      input.status === 'TP1_HIT' ||
      input.status === 'CLOSED_WIN' ||
      input.status === 'CLOSED_LOSS')
  ) {
    const vipPrefix = input.isVip ? '[VIP] ' : '';
    const vipTag = input.isVip ? 'VIP ' : '';
    const hasPositiveRunningPips =
      hasResult && input.resultPips! > 0;

    let pipsLinePlain = '';
    let pipsLineHtml = '';
    if (input.status !== 'IN_PROFIT' && (hasResult || hasPartial)) {
      if (hasPartial && hasResult) {
        const totalStr = `${totalSettledPips >= 0 ? '+' : ''}${totalSettledPips.toFixed(1)} pips`;
        const partStr = `${input.partialPips! >= 0 ? '+' : ''}${input.partialPips!.toFixed(1)}p partial`;
        const runStr = `${input.resultPips! >= 0 ? '+' : ''}${input.resultPips!.toFixed(1)}p runner`;
        pipsLinePlain = `Result: ${totalStr} (${partStr}, ${runStr})`;
        pipsLineHtml = `• <b>Result:</b> <b>${escapeTelegramHtml(totalStr)}</b> (${escapeTelegramHtml(partStr)}, ${escapeTelegramHtml(runStr)})`;
      } else if (hasPartial && !hasResult) {
        const partStr = `${input.partialPips! >= 0 ? '+' : ''}${input.partialPips!.toFixed(1)} pips banked`;
        pipsLinePlain = `Secured: ${partStr}`;
        pipsLineHtml = `• <b>Secured:</b> <b>${escapeTelegramHtml(partStr)}</b>`;
      } else if (hasResult) {
        const resStr = `${input.resultPips! >= 0 ? '+' : ''}${input.resultPips!.toFixed(1)} pips`;
        pipsLinePlain = `Result: ${resStr}`;
        pipsLineHtml = `• <b>Result:</b> <b>${escapeTelegramHtml(resStr)}</b>`;
      }
    }

    let badge = '📈';
    let statusTitle = 'RUNNING IN PROFIT';
    let statusSentencePlain = hasPositiveRunningPips
      ? `Our ${sideLabel} on ${input.symbol} (${input.timeframe}) is running +${input.resultPips!.toFixed(1)} pips in profit.`
      : `Our ${sideLabel} on ${input.symbol} (${input.timeframe}) is running in profit.`;
    let statusSentenceHtml = hasPositiveRunningPips
      ? `Our ${directionEmoji} <b>${escapeTelegramHtml(sideLabel)}</b> on <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(input.timeframe)}) is running <b>+${escapeTelegramHtml(input.resultPips!.toFixed(1))} pips</b> in profit.`
      : `Our ${directionEmoji} <b>${escapeTelegramHtml(sideLabel)}</b> on <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(input.timeframe)}) is running in profit.`;

    if (input.status === 'TP1_HIT') {
      badge = '🎯';
      statusTitle = 'TP1 SECURED';
      statusSentencePlain = `Take Profit 1 has been reached on ${input.symbol} (${sideLabel}, ${input.timeframe}).`;
      statusSentenceHtml = `Take Profit 1 has been reached on <b>${escapeTelegramHtml(input.symbol)}</b> (${directionEmoji} <b>${escapeTelegramHtml(sideLabel)}</b>, ${escapeTelegramHtml(input.timeframe)}).`;
    } else if (input.status === 'CLOSED_WIN') {
      badge = '✅';
      statusTitle = 'TRADE CLOSED IN PROFIT';
      statusSentencePlain = `Our ${sideLabel} on ${input.symbol} (${input.timeframe}) has closed in profit.`;
      statusSentenceHtml = `Our ${directionEmoji} <b>${escapeTelegramHtml(sideLabel)}</b> on <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(input.timeframe)}) has closed in profit.`;
    } else if (input.status === 'CLOSED_LOSS') {
      badge = '🛑';
      statusTitle = 'TRADE STOPPED OUT';
      statusSentencePlain = `Our ${sideLabel} on ${input.symbol} (${input.timeframe}) hit Stop Loss and is now closed.`;
      statusSentenceHtml = `Our ${directionEmoji} <b>${escapeTelegramHtml(sideLabel)}</b> on <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(input.timeframe)}) hit Stop Loss and is now closed.`;
    }

    headline = `${vipPrefix}${statusTitle}: ${sideLabel} ${input.symbol} (${input.timeframe})`;

    const htmlSections = [
      `${badge} <b>FBM FOREX — ${vipTag}${escapeTelegramHtml(statusTitle)}</b>`,
      statusSentenceHtml,
      (input.status === 'IN_PROFIT' || input.status === 'TP1_HIT') && input.movedToBreakeven
        ? '🛡 Stop Loss moved to breakeven.'
        : '',
      pipsLineHtml,
      notes ? `📝 <b>Analyst Notes:</b>\n${escapeTelegramHtml(notes)}` : '',
    ].filter(Boolean);

    const plainSections = [
      `FBM FOREX — ${vipTag}${statusTitle}`,
      statusSentencePlain,
      (input.status === 'IN_PROFIT' || input.status === 'TP1_HIT') && input.movedToBreakeven
        ? 'Stop Loss moved to breakeven.'
        : '',
      pipsLinePlain,
      notes ? `Analyst Notes:\n${notes}` : '',
    ].filter(Boolean);

    htmlText = htmlSections.join('\n\n');
    plainText = plainSections.join('\n\n');
  } else {
    let badge = '📊';
    let statusTitle = 'NEW TRADE SETUP';
    let statusSentencePlain = `A new ${sideLabel} setup on ${input.symbol} (${input.timeframe}) is now active.`;
    let statusSentenceHtml = `A new ${directionEmoji} <b>${escapeTelegramHtml(sideLabel)}</b> setup on <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(input.timeframe)}) is now live on the desk.`;

    if (input.eventKind === 'TRADE_UPDATE') {
      if (input.editedInPlace) {
        badge = '📊';
        statusTitle = 'TRADE SETUP (UPDATED)';
        statusSentencePlain = `Our ${sideLabel} setup on ${input.symbol} (${input.timeframe}) has been updated. Current levels below:`;
        statusSentenceHtml = `Our ${directionEmoji} <b>${escapeTelegramHtml(
          sideLabel
        )}</b> setup on <b>${escapeTelegramHtml(
          input.symbol
        )}</b> (${escapeTelegramHtml(
          input.timeframe
        )}) has been updated. Current levels below:`;
      } else {
        badge = '🔄';
        statusTitle = 'TRADE LEVELS UPDATED';
        statusSentencePlain = `The setup levels for our ${sideLabel} trade on ${input.symbol} (${input.timeframe}) have been updated. Please review the latest prices below.`;
        statusSentenceHtml = `The setup levels for our ${directionEmoji} <b>${escapeTelegramHtml(
          sideLabel
        )}</b> trade on <b>${escapeTelegramHtml(
          input.symbol
        )}</b> (${escapeTelegramHtml(
          input.timeframe
        )}) have been updated. Please review the latest prices below.`;
      }
    } else if (input.status === 'ACTIVE') {
      if (input.eventKind === 'LIMIT_FILLED') {
        badge = '🎯';
        statusTitle = 'LIMIT ORDER ACTIVE';
        statusSentencePlain = `Our ${input.side} Limit order on ${input.symbol} (${input.timeframe}) reached entry (${input.entryPrice}) and the trade is now active.`;
        statusSentenceHtml = `Our ${directionEmoji} <b>${escapeTelegramHtml(
          input.side
        )} Limit</b> order on <b>${escapeTelegramHtml(
          input.symbol
        )}</b> (${escapeTelegramHtml(
          input.timeframe
        )}) reached entry (<code>${escapeTelegramHtml(
          input.entryPrice
        )}</code>) and the trade is now active.`;
      } else if (input.eventKind === 'OUTCOME_UPDATE') {
        badge = '🔔';
        statusTitle = 'TRADE REOPENED';
        statusSentencePlain = `The ${sideLabel} setup on ${input.symbol} (${input.timeframe}) has been reopened and is active again.`;
        statusSentenceHtml = `The ${directionEmoji} <b>${escapeTelegramHtml(sideLabel)}</b> setup on <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(input.timeframe)}) has been reopened and is active again.`;
      } else if (input.isVip) {
        statusSentencePlain = unlockVipLevels
          ? `VIP Member Signal: A new ${sideLabel} setup on ${input.symbol} (${input.timeframe}) is now active.`
          : `A new VIP ${sideLabel} setup on ${input.symbol} (${input.timeframe}) has just been published.`;
        statusSentenceHtml = unlockVipLevels
          ? `👑 <b>VIP Signal:</b> A new ${directionEmoji} <b>${escapeTelegramHtml(sideLabel)}</b> setup on <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(input.timeframe)}) is now active.`
          : `A new <b>VIP</b> ${directionEmoji} <b>${escapeTelegramHtml(sideLabel)}</b> setup on <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(input.timeframe)}) has just been published.`;
      }
    }

    const hasRisk = Boolean(riskPct && riskPct.toLowerCase() !== 'off');
    const pipsStr =
      input.eventKind !== 'TRADE_UPDATE' && hasResult
        ? `${input.resultPips! >= 0 ? '+' : ''}${input.resultPips!.toFixed(1)} pips`
        : '';
    const entryLabel = input.orderType === 'LIMIT' ? 'Limit Entry' : 'Entry Price';
    const vipPrefix = input.isVip ? '[VIP] ' : '';
    const vipHeaderTag = input.isVip ? 'VIP ' : '';
    headline = `${vipPrefix}${statusTitle}: ${sideLabel} ${input.symbol} (${input.timeframe})`;

    if (input.isVip && !unlockVipLevels) {
      const htmlSections = [
        `${badge} <b>FBM FOREX — VIP ${escapeTelegramHtml(statusTitle)}</b>`,
        statusSentenceHtml,
        [
          `• <b>Pair:</b> ${escapeTelegramHtml(input.symbol)} (${escapeTelegramHtml(input.timeframe)})`,
          `• <b>Direction:</b> ${escapeTelegramHtml(sideLabel)}`,
          hasRisk ? `• <b>Suggested Risk:</b> ${escapeTelegramHtml(riskPct)}` : '',
          pipsStr ? `• <b>Result:</b> <b>${escapeTelegramHtml(pipsStr)}</b>` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        notes ? `📝 <b>Analyst Notes:</b>\n${escapeTelegramHtml(notes)}` : '',
        '🔒 <i>Exact Entry, Stop Loss, and Take Profit levels are unlocked for approved VIP members on the fbm forex website.</i>',
      ].filter(Boolean);

      const plainSections = [
        `FBM FOREX — VIP ${statusTitle}`,
        statusSentencePlain,
        [
          `Pair: ${input.symbol} (${input.timeframe})`,
          `Direction: ${sideLabel}`,
          hasRisk ? `Suggested Risk: ${riskPct}` : '',
          pipsStr ? `Result: ${pipsStr}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        notes ? `Analyst Notes:\n${notes}` : '',
        'Exact Entry, Stop Loss, and Take Profit levels are unlocked for approved VIP members on the fbm forex website.',
      ].filter(Boolean);

      htmlText = htmlSections.join('\n\n');
      plainText = plainSections.join('\n\n');
    } else {
      const htmlDetails = [
        `• <b>${entryLabel}:</b> <code>${escapeTelegramHtml(input.entryPrice)}</code>`,
        `• <b>Stop Loss:</b> <code>${escapeTelegramHtml(input.stopLoss)}</code>`,
        tp1 ? `• <b>Take Profit 1:</b> <code>${escapeTelegramHtml(tp1)}</code>` : '',
        tp2 ? `• <b>Take Profit 2:</b> <code>${escapeTelegramHtml(tp2)}</code>` : '',
        hasRisk ? `• <b>Suggested Risk:</b> ${escapeTelegramHtml(riskPct)}` : '',
        pipsStr ? `• <b>Result:</b> <b>${escapeTelegramHtml(pipsStr)}</b>` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const plainDetails = [
        `${entryLabel}: ${input.entryPrice}`,
        `Stop Loss: ${input.stopLoss}`,
        tp1 ? `Take Profit 1: ${tp1}` : '',
        tp2 ? `Take Profit 2: ${tp2}` : '',
        hasRisk ? `Suggested Risk: ${riskPct}` : '',
        pipsStr ? `Result: ${pipsStr}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const htmlSections = [
        `${badge} <b>FBM FOREX — ${vipHeaderTag}${escapeTelegramHtml(statusTitle)}</b>`,
        statusSentenceHtml,
        htmlDetails,
        notes ? `📝 <b>Analyst Notes:</b>\n${escapeTelegramHtml(notes)}` : '',
      ].filter(Boolean);

      const plainSections = [
        `FBM FOREX — ${vipHeaderTag}${statusTitle}`,
        statusSentencePlain,
        plainDetails,
        notes ? `Analyst Notes:\n${notes}` : '',
      ].filter(Boolean);

      htmlText = htmlSections.join('\n\n');
      plainText = plainSections.join('\n\n');
    }
  }

  if (input.includeLinks) {
    const tUrl = input.tradesUrl || 'https://fbmforex.app/#trades';
    const cUrl = input.liveChatUrl || 'https://fbmforex.app/#live-chat';
    const linkHtml = `🔗 <a href="${escapeTelegramHtml(tUrl)}">View Full Setup on Website</a>  •  <a href="${escapeTelegramHtml(cUrl)}">Join Live Q&amp;A</a>`;
    const linkPlain = `View full setup and join Live Q&A on the website:\nWebsite: ${tUrl}\nLive Q&A: ${cUrl}`;
    htmlText = `${htmlText}\n\n${linkHtml}`;
    plainText = `${plainText}\n\n${linkPlain}`;
  }

  return { headline, plainText, htmlText };
}

export interface RecapAlertInput {
  periodLabel: string;
  totalClosed: number;
  wins: number;
  losses: number;
  winRatePct: number;
  netPips: number;
  topPair?: string;
  topPairPips?: number;
  deskNote?: string;
  includeLinks?: boolean;
  trackRecordUrl?: string;
}

export function buildFormattedRecapAlert(input: RecapAlertInput): {
  headline: string;
  plainText: string;
  htmlText: string;
} {
  const periodTitle = input.periodLabel.trim().toUpperCase();
  const pipsStr = `${input.netPips >= 0 ? '+' : ''}${input.netPips.toFixed(1)} pips`;
  const winRateStr = `${input.winRatePct.toFixed(0)}%`;
  const hasTop = Boolean(input.topPair && typeof input.topPairPips === 'number');
  const topPairStr = hasTop
    ? `${input.topPair} (${input.topPairPips! >= 0 ? '+' : ''}${input.topPairPips!.toFixed(1)}p)`
    : '';
  const note = (input.deskNote || '').trim();

  const headline = `${input.periodLabel} Track Record Recap: ${pipsStr} (${input.wins}W / ${input.losses}L)`;

  const htmlStats = [
    `• <b>Settled Trades:</b> ${input.totalClosed} (${input.wins}W / ${input.losses}L)`,
    `• <b>Verified Win Rate:</b> ${escapeTelegramHtml(winRateStr)}`,
    `• <b>Net Pips Captured:</b> <b>${escapeTelegramHtml(pipsStr)}</b>`,
    hasTop ? `• <b>Top Pair:</b> ${escapeTelegramHtml(topPairStr)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const plainStats = [
    `Settled Trades: ${input.totalClosed} (${input.wins}W / ${input.losses}L)`,
    `Verified Win Rate: ${winRateStr}`,
    `Net Pips Captured: ${pipsStr}`,
    hasTop ? `Top Pair: ${topPairStr}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const htmlSections = [
    `📊 <b>FBM FOREX — ${escapeTelegramHtml(periodTitle)} RECAP</b>`,
    `Here is our verified desk performance summary for the <b>${escapeTelegramHtml(input.periodLabel.toLowerCase())}</b>:`,
    htmlStats,
    note ? `📝 <b>Analyst Notes:</b>\n${escapeTelegramHtml(note)}` : '',
  ].filter(Boolean);

  const plainSections = [
    `FBM FOREX — ${periodTitle} RECAP`,
    `Here is our verified desk performance summary for the ${input.periodLabel.toLowerCase()}:`,
    plainStats,
    note ? `Analyst Notes:\n${note}` : '',
  ].filter(Boolean);

  let htmlText = htmlSections.join('\n\n');
  let plainText = plainSections.join('\n\n');

  if (input.includeLinks) {
    const trUrl = input.trackRecordUrl || 'https://fbmforex.app/#track-record';
    htmlText += `\n\n📈 <a href="${escapeTelegramHtml(trUrl)}">Inspect Full Verified Ledger</a>`;
    plainText += `\n\nInspect Full Verified Ledger:\n${trUrl}`;
  }

  return { headline, plainText, htmlText };
}
