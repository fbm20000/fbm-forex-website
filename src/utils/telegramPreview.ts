export function escapeTelegramHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export type TradeAlertOutcomeHint =
  | 'FULL_TP_HIT'
  | 'TP2_HIT'
  | 'BREAKEVEN'
  | 'MANUAL_CLOSE';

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
  outcomeHint?: TradeAlertOutcomeHint;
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
  const isLimit = orderType === 'LIMIT';
  const sideDisplay = isLimit ? `${input.side} Limit` : input.side;
  const riskPct = input.riskPct || 'Off';
  const tp1 = (input.tp1 || '').trim();
  const tp2 = (input.tp2 || '').trim();
  const tp1Label = tp2 ? 'TP1' : 'TP';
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

    const badge = isNearTp2 ? '🎯' : '🔥';
    const statusTitle = `APPROACHING ${targetNum}`;
    const runningStr =
      runPips !== undefined && runPips > 0
        ? ` (+${runPips.toFixed(1)} pips in profit)`
        : '';
    const remStr =
      remPips !== undefined ? `${remPips.toFixed(1)} pips away from ` : 'close to ';
    const priceSuffix = showTargetPrice ? ` (${targetPrice})` : '';

    const statusSentencePlain = `${input.symbol} (${sideDisplay}, ${input.timeframe}) is ${remStr}${targetNum}${priceSuffix}${runningStr}.`;
    const statusSentenceHtml = `${directionEmoji} <b>${escapeTelegramHtml(
      input.symbol
    )}</b> (${escapeTelegramHtml(sideDisplay)}, ${escapeTelegramHtml(
      input.timeframe
    )}) is ${escapeTelegramHtml(remStr)}<b>${targetNum}${
      showTargetPrice ? ` (<code>${escapeTelegramHtml(targetPrice!)}</code>)` : ''
    }</b>${
      runPips !== undefined && runPips > 0
        ? ` (<b>+${escapeTelegramHtml(runPips.toFixed(1))} pips</b> in profit)`
        : ''
    }.`;

    headline = `${vipPrefix}${statusTitle}: ${sideDisplay} ${input.symbol} (${input.timeframe})`;

    const htmlSections = [
      `${badge} <b>FBM FOREX — ${vipTag}${statusTitle}</b>`,
      statusSentenceHtml,
      input.movedToBreakeven ? '🛡 Stop Loss is at breakeven.' : '',
      notes ? `📝 <b>Notes:</b>\n${escapeTelegramHtml(notes)}` : '',
    ].filter(Boolean);

    const plainSections = [
      `FBM FOREX — ${vipTag}${statusTitle}`,
      statusSentencePlain,
      input.movedToBreakeven ? 'Stop Loss is at breakeven.' : '',
      notes ? `Notes:\n${notes}` : '',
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
    const hasPositiveRunningPips = hasResult && input.resultPips! > 0;
    const isTp2Hit =
      input.status === 'CLOSED_WIN' && input.outcomeHint === 'TP2_HIT';
    const isFullTpHit =
      input.status === 'CLOSED_WIN' && input.outcomeHint === 'FULL_TP_HIT';
    const isBreakevenClose =
      input.status === 'CLOSED_WIN' && input.outcomeHint === 'BREAKEVEN';
    const isManualClose =
      (input.status === 'CLOSED_WIN' || input.status === 'CLOSED_LOSS') &&
      input.outcomeHint === 'MANUAL_CLOSE';

    let pipsLinePlain = '';
    let pipsLineHtml = '';
    if (input.status !== 'IN_PROFIT' && (hasResult || hasPartial)) {
      if (hasPartial && hasResult) {
        const totalStr = `${totalSettledPips >= 0 ? '+' : ''}${totalSettledPips.toFixed(1)} pips`;
        const partStr = `${input.partialPips! >= 0 ? '+' : ''}${input.partialPips!.toFixed(1)}p TP1`;
        const runStr = isBreakevenClose
          ? `${input.resultPips!.toFixed(1)}p remaining`
          : isTp2Hit
          ? `${input.resultPips! >= 0 ? '+' : ''}${input.resultPips!.toFixed(1)}p TP2`
          : `${input.resultPips! >= 0 ? '+' : ''}${input.resultPips!.toFixed(1)}p final`;
        pipsLinePlain = `Result: ${totalStr} (${partStr}, ${runStr})`;
        pipsLineHtml = `• <b>Result:</b> <b>${escapeTelegramHtml(totalStr)}</b> (${escapeTelegramHtml(partStr)}, ${escapeTelegramHtml(runStr)})`;
      } else if (hasPartial && !hasResult) {
        const partStr = `${input.partialPips! >= 0 ? '+' : ''}${input.partialPips!.toFixed(1)} pips`;
        pipsLinePlain = `Profit Secured: ${partStr}`;
        pipsLineHtml = `• <b>Profit Secured:</b> <b>${escapeTelegramHtml(partStr)}</b>`;
      } else if (hasResult) {
        const resStr = `${input.resultPips! > 0 ? '+' : ''}${input.resultPips!.toFixed(1)} pips`;
        pipsLinePlain = `Result: ${resStr}`;
        pipsLineHtml = `• <b>Result:</b> <b>${escapeTelegramHtml(resStr)}</b>`;
      }
    }

    let badge = '📈';
    let statusTitle = 'RUNNING IN PROFIT';
    let statusSentencePlain = hasPositiveRunningPips
      ? `${input.symbol} (${sideDisplay}, ${input.timeframe}) is running +${input.resultPips!.toFixed(1)} pips in profit.`
      : `${input.symbol} (${sideDisplay}, ${input.timeframe}) is running in profit.`;
    let statusSentenceHtml = hasPositiveRunningPips
      ? `${directionEmoji} <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(sideDisplay)}, ${escapeTelegramHtml(input.timeframe)}) is running <b>+${escapeTelegramHtml(input.resultPips!.toFixed(1))} pips</b> in profit.`
      : `${directionEmoji} <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(sideDisplay)}, ${escapeTelegramHtml(input.timeframe)}) is running in profit.`;

    if (input.status === 'TP1_HIT') {
      badge = '🎯';
      statusTitle = 'TP1 HIT';
      statusSentencePlain = `${input.symbol} (${sideDisplay}, ${input.timeframe}) hit TP1.`;
      statusSentenceHtml = `${directionEmoji} <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(sideDisplay)}, ${escapeTelegramHtml(input.timeframe)}) hit <b>TP1</b>.`;
    } else if (isFullTpHit) {
      badge = '✅';
      statusTitle = 'FULL TP HIT';
      statusSentencePlain = `${input.symbol} (${sideDisplay}, ${input.timeframe}) hit the full target. Trade closed in profit.`;
      statusSentenceHtml = `${directionEmoji} <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(sideDisplay)}, ${escapeTelegramHtml(input.timeframe)}) hit the <b>full target</b>. Trade closed in profit.`;
    } else if (isTp2Hit) {
      badge = '✅';
      statusTitle = 'TP2 HIT';
      statusSentencePlain = `${input.symbol} (${sideDisplay}, ${input.timeframe}) hit TP2. Trade closed in profit.`;
      statusSentenceHtml = `${directionEmoji} <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(sideDisplay)}, ${escapeTelegramHtml(input.timeframe)}) hit <b>TP2</b>. Trade closed in profit.`;
    } else if (isBreakevenClose) {
      badge = '🛡';
      statusTitle = 'CLOSED AT BREAKEVEN';
      statusSentencePlain =
        hasPartial && input.partialPips! > 0
          ? `${input.symbol} (${sideDisplay}, ${input.timeframe}) closed the remaining position at breakeven after TP1.`
          : `${input.symbol} (${sideDisplay}, ${input.timeframe}) closed at breakeven.`;
      statusSentenceHtml =
        hasPartial && input.partialPips! > 0
          ? `${directionEmoji} <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(sideDisplay)}, ${escapeTelegramHtml(input.timeframe)}) closed the remaining position at breakeven after TP1.`
          : `${directionEmoji} <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(sideDisplay)}, ${escapeTelegramHtml(input.timeframe)}) closed at breakeven.`;
    } else if (isManualClose && input.status === 'CLOSED_WIN') {
      badge = '✅';
      statusTitle = 'TRADE CLOSED';
      const inProfitSuffix = !hasResult || input.resultPips! >= 0 ? ' in profit' : '';
      statusSentencePlain = `${input.symbol} (${sideDisplay}, ${input.timeframe}) closed manually${inProfitSuffix}.`;
      statusSentenceHtml = `${directionEmoji} <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(sideDisplay)}, ${escapeTelegramHtml(input.timeframe)}) closed manually${inProfitSuffix}.`;
    } else if (isManualClose && input.status === 'CLOSED_LOSS') {
      badge = '🛑';
      statusTitle = 'TRADE CLOSED';
      statusSentencePlain = `${input.symbol} (${sideDisplay}, ${input.timeframe}) closed manually.`;
      statusSentenceHtml = `${directionEmoji} <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(sideDisplay)}, ${escapeTelegramHtml(input.timeframe)}) closed manually.`;
    } else if (input.status === 'CLOSED_WIN') {
      badge = '✅';
      statusTitle = 'TRADE CLOSED IN PROFIT';
      statusSentencePlain = `${input.symbol} (${sideDisplay}, ${input.timeframe}) closed in profit.`;
      statusSentenceHtml = `${directionEmoji} <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(sideDisplay)}, ${escapeTelegramHtml(input.timeframe)}) closed in profit.`;
    } else if (input.status === 'CLOSED_LOSS') {
      badge = '🛑';
      statusTitle = 'STOP LOSS HIT';
      statusSentencePlain = `${input.symbol} (${sideDisplay}, ${input.timeframe}) hit Stop Loss. Trade closed.`;
      statusSentenceHtml = `${directionEmoji} <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(sideDisplay)}, ${escapeTelegramHtml(input.timeframe)}) hit Stop Loss. Trade closed.`;
    }

    headline = `${vipPrefix}${statusTitle}: ${sideDisplay} ${input.symbol} (${input.timeframe})`;

    const htmlSections = [
      `${badge} <b>FBM FOREX — ${vipTag}${escapeTelegramHtml(statusTitle)}</b>`,
      statusSentenceHtml,
      (input.status === 'IN_PROFIT' || input.status === 'TP1_HIT') && input.movedToBreakeven
        ? '🛡 Stop Loss moved to breakeven.'
        : '',
      pipsLineHtml,
      notes ? `📝 <b>Notes:</b>\n${escapeTelegramHtml(notes)}` : '',
    ].filter(Boolean);

    const plainSections = [
      `FBM FOREX — ${vipTag}${statusTitle}`,
      statusSentencePlain,
      (input.status === 'IN_PROFIT' || input.status === 'TP1_HIT') && input.movedToBreakeven
        ? 'Stop Loss moved to breakeven.'
        : '',
      pipsLinePlain,
      notes ? `Notes:\n${notes}` : '',
    ].filter(Boolean);

    htmlText = htmlSections.join('\n\n');
    plainText = plainSections.join('\n\n');
  } else {
    let badge = '📊';
    let statusTitle = 'NEW TRADE SETUP';

    let statusSentencePlain = '';
    let statusSentenceHtml = '';

    if (input.eventKind === 'TRADE_UPDATE') {
      if (input.editedInPlace) {
        statusTitle = 'TRADE UPDATED';
        statusSentencePlain = `Updated ${sideDisplay} — ${input.symbol} (${input.timeframe})`;
        statusSentenceHtml = `${directionEmoji} <b>Updated ${escapeTelegramHtml(sideDisplay)} — ${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(input.timeframe)})`;
      } else {
        badge = '🔄';
        statusTitle = 'TRADE UPDATED';
        statusSentencePlain = `Updated levels for ${input.symbol} (${sideDisplay}, ${input.timeframe})`;
        statusSentenceHtml = `${directionEmoji} <b>Updated levels for ${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(sideDisplay)}, ${escapeTelegramHtml(input.timeframe)})`;
      }
    } else if (input.status === 'ACTIVE') {
      if (input.eventKind === 'LIMIT_FILLED') {
        badge = '🎯';
        statusTitle = 'LIMIT ORDER ACTIVATED';
        statusSentencePlain = `${input.side} Limit on ${input.symbol} (${input.timeframe}) is now active at ${input.entryPrice}.`;
        statusSentenceHtml = `${directionEmoji} <b>${escapeTelegramHtml(input.side)} Limit on ${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(input.timeframe)}) is now active at <code>${escapeTelegramHtml(input.entryPrice)}</code>.`;
      } else if (input.eventKind === 'OUTCOME_UPDATE') {
        badge = '🔔';
        statusTitle = 'TRADE REOPENED';
        statusSentencePlain = `${input.symbol} (${sideDisplay}, ${input.timeframe}) is active again.`;
        statusSentenceHtml = `${directionEmoji} <b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(sideDisplay)}, ${escapeTelegramHtml(input.timeframe)}) is active again.`;
      } else if (isLimit) {
        statusTitle = `${input.side} LIMIT`;
        statusSentencePlain = `${input.side} Limit — ${input.symbol} (${input.timeframe})`;
        statusSentenceHtml = `${directionEmoji} <b>${escapeTelegramHtml(input.side)} Limit — ${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(input.timeframe)})`;
      } else {
        statusTitle = `${input.side} NOW`;
        statusSentencePlain = `${input.side} ${input.symbol} Now (${input.timeframe})`;
        statusSentenceHtml = `${directionEmoji} <b>${escapeTelegramHtml(input.side)} ${escapeTelegramHtml(input.symbol)} Now</b> (${escapeTelegramHtml(input.timeframe)})`;
      }
    }

    const hasRisk = Boolean(riskPct && riskPct.toLowerCase() !== 'off');
    const pipsStr =
      input.eventKind !== 'TRADE_UPDATE' && hasResult
        ? `${input.resultPips! >= 0 ? '+' : ''}${input.resultPips!.toFixed(1)} pips`
        : '';
    const entryLabel = isLimit ? 'Limit Entry' : 'Entry Price';
    const vipPrefix = input.isVip ? '[VIP] ' : '';
    const vipHeaderTag = input.isVip ? 'VIP ' : '';
    headline = `${vipPrefix}${statusTitle}: ${sideDisplay} ${input.symbol} (${input.timeframe})`;

    if (input.isVip && !unlockVipLevels) {
      const htmlSections = [
        `${badge} <b>FBM FOREX — VIP ${escapeTelegramHtml(statusTitle)}</b>`,
        statusSentenceHtml,
        [
          `• <b>Pair:</b> ${escapeTelegramHtml(input.symbol)} (${escapeTelegramHtml(input.timeframe)})`,
          `• <b>Direction:</b> ${escapeTelegramHtml(sideDisplay)}`,
          hasRisk ? `• <b>Risk:</b> ${escapeTelegramHtml(riskPct)}` : '',
          pipsStr ? `• <b>Result:</b> <b>${escapeTelegramHtml(pipsStr)}</b>` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        notes ? `📝 <b>Notes:</b>\n${escapeTelegramHtml(notes)}` : '',
        '🔒 <i>Entry, SL, and TP levels are for VIP members on the website.</i>',
      ].filter(Boolean);

      const plainSections = [
        `FBM FOREX — VIP ${statusTitle}`,
        statusSentencePlain,
        [
          `Pair: ${input.symbol} (${input.timeframe})`,
          `Direction: ${sideDisplay}`,
          hasRisk ? `Risk: ${riskPct}` : '',
          pipsStr ? `Result: ${pipsStr}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        notes ? `Notes:\n${notes}` : '',
        'Entry, SL, and TP levels are for VIP members on the website.',
      ].filter(Boolean);

      htmlText = htmlSections.join('\n\n');
      plainText = plainSections.join('\n\n');
    } else {
      const htmlDetails = [
        `• <b>${entryLabel}:</b> <code>${escapeTelegramHtml(input.entryPrice)}</code>`,
        `• <b>Stop Loss:</b> <code>${escapeTelegramHtml(input.stopLoss)}</code>`,
        tp1 ? `• <b>${tp1Label}:</b> <code>${escapeTelegramHtml(tp1)}</code>` : '',
        tp2 ? `• <b>TP2:</b> <code>${escapeTelegramHtml(tp2)}</code>` : '',
        hasRisk ? `• <b>Risk:</b> ${escapeTelegramHtml(riskPct)}` : '',
        pipsStr ? `• <b>Result:</b> <b>${escapeTelegramHtml(pipsStr)}</b>` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const plainDetails = [
        `${entryLabel}: ${input.entryPrice}`,
        `Stop Loss: ${input.stopLoss}`,
        tp1 ? `${tp1Label}: ${tp1}` : '',
        tp2 ? `TP2: ${tp2}` : '',
        hasRisk ? `Risk: ${riskPct}` : '',
        pipsStr ? `Result: ${pipsStr}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const htmlSections = [
        `${badge} <b>FBM FOREX — ${vipHeaderTag}${escapeTelegramHtml(statusTitle)}</b>`,
        statusSentenceHtml,
        htmlDetails,
        notes ? `📝 <b>Notes:</b>\n${escapeTelegramHtml(notes)}` : '',
      ].filter(Boolean);

      const plainSections = [
        `FBM FOREX — ${vipHeaderTag}${statusTitle}`,
        statusSentencePlain,
        plainDetails,
        notes ? `Notes:\n${notes}` : '',
      ].filter(Boolean);

      htmlText = htmlSections.join('\n\n');
      plainText = plainSections.join('\n\n');
    }
  }

  if (input.includeLinks) {
    const tUrl = input.tradesUrl || 'https://fbmforex.app/#trades';
    const cUrl = input.liveChatUrl || 'https://fbmforex.app/#live-chat';
    const linkHtml = `🔗 <a href="${escapeTelegramHtml(tUrl)}">View Setup on Website</a>  •  <a href="${escapeTelegramHtml(cUrl)}">Live Q&amp;A</a>`;
    const linkPlain = `Website: ${tUrl}\nLive Q&A: ${cUrl}`;
    htmlText = `${htmlText}\n\n${linkHtml}`;
    plainText = `${plainText}\n\n${linkPlain}`;
  }

  return { headline, plainText, htmlText };
}

export interface VipPublicTeaserInput {
  symbol: string;
  side: string;
  orderType?: string;
  timeframe: string;
  status: string;
  eventKind: string;
  resultPips?: number;
  partialPips?: number;
  outcomeHint?: TradeAlertOutcomeHint;
  tradesUrl?: string;
}

export function buildVipPublicTeaserAlert(input: VipPublicTeaserInput): {
  skip: boolean;
  plainText: string;
  htmlText: string;
} {
  const status = String(input.status || 'ACTIVE').toUpperCase();
  const eventKind = String(input.eventKind || 'NEW_TRADE').toUpperCase();

  if (
    status === 'CLOSED_LOSS' ||
    eventKind === 'NEAR_TP1' ||
    eventKind === 'NEAR_TP2'
  ) {
    return { skip: true, plainText: '', htmlText: '' };
  }

  const side = input.side === 'SELL' ? 'SELL' : 'BUY';
  const orderType = input.orderType || 'OFF';
  const sideDisplay =
    orderType === 'LIMIT'
      ? `${side} Limit`
      : orderType === 'MARKET'
      ? `${side} Now`
      : `${side} Now`;
  const cleanTradesUrl =
    input.tradesUrl && input.tradesUrl.startsWith('https://')
      ? input.tradesUrl
      : '';

  if (eventKind === 'LIMIT_FILLED') {
    const html = [
      `🔒 <b>FBM FOREX — VIP LIMIT ACTIVATED</b>`,
      `<b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(
        side
      )} Limit, ${escapeTelegramHtml(input.timeframe)}) is now active in VIP.`,
      '<i>Entry, Stop Loss, and TP levels are for VIP members.</i>',
      cleanTradesUrl
        ? `👉 <a href="${escapeTelegramHtml(cleanTradesUrl)}">View VIP Access</a>`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    const plain = [
      `FBM FOREX — VIP LIMIT ACTIVATED`,
      `${input.symbol} (${side} Limit, ${input.timeframe}) is now active in VIP.`,
      'Entry, Stop Loss, and TP levels are for VIP members.',
      cleanTradesUrl ? `View VIP Access: ${cleanTradesUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    return { skip: false, plainText: plain, htmlText: html };
  }

  if (eventKind === 'TRADE_UPDATE') {
    const html = [
      `🔒 <b>FBM FOREX — VIP TRADE UPDATED</b>`,
      `<b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(
        sideDisplay
      )}, ${escapeTelegramHtml(input.timeframe)}) levels were updated in VIP.`,
      '<i>Exact trade levels are for VIP members.</i>',
      cleanTradesUrl
        ? `👉 <a href="${escapeTelegramHtml(cleanTradesUrl)}">View VIP Access</a>`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    const plain = [
      `FBM FOREX — VIP TRADE UPDATED`,
      `${input.symbol} (${sideDisplay}, ${input.timeframe}) levels were updated in VIP.`,
      'Exact trade levels are for VIP members.',
      cleanTradesUrl ? `View VIP Access: ${cleanTradesUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    return { skip: false, plainText: plain, htmlText: html };
  }

  if (eventKind === 'OUTCOME_UPDATE' && status === 'ACTIVE') {
    const html = [
      `🔒 <b>FBM FOREX — VIP TRADE REOPENED</b>`,
      `<b>${escapeTelegramHtml(input.symbol)}</b> (${escapeTelegramHtml(
        sideDisplay
      )}, ${escapeTelegramHtml(input.timeframe)}) is active again in VIP.`,
      cleanTradesUrl
        ? `👉 <a href="${escapeTelegramHtml(cleanTradesUrl)}">View VIP Access</a>`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    const plain = [
      `FBM FOREX — VIP TRADE REOPENED`,
      `${input.symbol} (${sideDisplay}, ${input.timeframe}) is active again in VIP.`,
      cleanTradesUrl ? `View VIP Access: ${cleanTradesUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    return { skip: false, plainText: plain, htmlText: html };
  }

  if (
    eventKind !== 'TRADE_UPDATE' &&
    (status === 'TP1_HIT' || status === 'CLOSED_WIN' || status === 'IN_PROFIT')
  ) {
    const totalSettled =
      (typeof input.partialPips === 'number' ? input.partialPips : 0) +
      (typeof input.resultPips === 'number' ? input.resultPips : 0);
    const hasAnySettled =
      typeof input.partialPips === 'number' || typeof input.resultPips === 'number';
    const pipBadge = hasAnySettled
      ? `${totalSettled > 0 ? '+' : ''}${
          Number.isInteger(totalSettled)
            ? totalSettled.toFixed(0)
            : totalSettled.toFixed(1)
        } pips`
      : '';
    const statusLabel =
      status === 'TP1_HIT'
        ? 'TP1 HIT'
        : status === 'CLOSED_WIN'
        ? input.outcomeHint === 'FULL_TP_HIT'
          ? 'FULL TP HIT'
          : input.outcomeHint === 'TP2_HIT'
          ? 'TP2 HIT'
          : input.outcomeHint === 'BREAKEVEN'
          ? 'CLOSED AT BREAKEVEN'
          : input.outcomeHint === 'MANUAL_CLOSE'
          ? 'TRADE CLOSED'
          : 'CLOSED IN PROFIT'
        : 'RUNNING IN PROFIT';

    const html = [
      `🔒 <b>FBM FOREX VIP UPDATE — ${escapeTelegramHtml(
        input.symbol
      )} (${escapeTelegramHtml(input.timeframe)})</b>`,
      `• <b>Setup:</b> ${escapeTelegramHtml(sideDisplay)}\n• <b>Status:</b> ${escapeTelegramHtml(
        statusLabel
      )}${pipBadge ? ` (<b>${escapeTelegramHtml(pipBadge)}</b>)` : ''}`,
      '<i>Full trade details and updates are shared in VIP.</i>',
      cleanTradesUrl
        ? `👉 <a href="${escapeTelegramHtml(cleanTradesUrl)}">Unlock VIP Access</a>`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const plain = [
      `FBM FOREX VIP UPDATE — ${input.symbol} (${input.timeframe})`,
      `Setup: ${sideDisplay}\nStatus: ${statusLabel}${pipBadge ? ` (${pipBadge})` : ''}`,
      'Full trade details and updates are shared in VIP.',
      cleanTradesUrl ? `Unlock VIP Access: ${cleanTradesUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    return { skip: false, plainText: plain, htmlText: html };
  }

  const html = [
    `🔒 <b>NEW VIP SIGNAL — ${escapeTelegramHtml(input.symbol)}</b>`,
    `• <b>Setup:</b> ${escapeTelegramHtml(sideDisplay)} (${escapeTelegramHtml(
      input.timeframe
    )})\n• <b>Levels:</b> Entry, Stop Loss &amp; TP targets are for VIP members.`,
    cleanTradesUrl
      ? `👉 <a href="${escapeTelegramHtml(cleanTradesUrl)}">View &amp; Request VIP Access</a>`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const plain = [
    `NEW VIP SIGNAL — ${input.symbol}`,
    `Setup: ${sideDisplay} (${input.timeframe})\nLevels: Entry, Stop Loss & TP targets are for VIP members.`,
    cleanTradesUrl ? `View & Request VIP Access: ${cleanTradesUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  return { skip: false, plainText: plain, htmlText: html };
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
