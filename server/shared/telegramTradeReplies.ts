export type TelegramTradeChannel = 'free' | 'vip';

export interface TelegramTradeOriginalMessageRef {
  channel: TelegramTradeChannel;
  chatId: string;
  messageId: number;
}

export interface TelegramTradeDeliveryResult {
  ok: boolean;
  error?: string;
  retryable?: boolean;
  missingOriginal?: boolean;
  edited?: boolean;
  messageIds?: number[];
  chatId?: string;
}

export function encodeTelegramTradeOriginalMessageRef(
  channel: TelegramTradeChannel,
  chatId: string,
  messageId: number
): string | null {
  if (
    !/^-?\d{1,20}$/.test(chatId) ||
    !Number.isSafeInteger(Number(chatId)) ||
    !Number.isSafeInteger(messageId) ||
    messageId <= 0
  ) {
    return null;
  }
  return `${channel}:${chatId}:${messageId}`;
}

export function parseTelegramTradeOriginalMessageRef(
  value: unknown
): TelegramTradeOriginalMessageRef | null {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^(free|vip):(-?\d{1,20}):([1-9]\d{0,19})$/);
  if (!match) return null;

  const messageId = Number(match[3]);
  if (
    !Number.isSafeInteger(Number(match[2])) ||
    !Number.isSafeInteger(messageId)
  ) {
    return null;
  }

  return {
    channel: match[1] as TelegramTradeChannel,
    chatId: match[2],
    messageId,
  };
}

export function telegramReplyFields(
  replyToMessageId: number | null
): { reply_to_message_id?: number } {
  if (
    typeof replyToMessageId !== 'number' ||
    !Number.isSafeInteger(replyToMessageId) ||
    replyToMessageId <= 0
  ) {
    return {};
  }
  return { reply_to_message_id: replyToMessageId };
}

export async function sendTelegramTradeUpdateReply(
  refs: unknown,
  channel: TelegramTradeChannel,
  send: (
    original: TelegramTradeOriginalMessageRef
  ) => Promise<TelegramTradeDeliveryResult>,
  log: (message: string) => void = (message) => console.warn(message),
  sendWithoutOriginal?: () => Promise<TelegramTradeDeliveryResult>
): Promise<TelegramTradeDeliveryResult> {
  const original = Array.isArray(refs)
    ? refs
        .map(parseTelegramTradeOriginalMessageRef)
        .find((ref) => ref?.channel === channel) ?? null
    : null;

  if (!original) {
    log(
      `Telegram trade update has no valid original ${channel} setup message reference.`
    );
    if (sendWithoutOriginal) {
      try {
        return await sendWithoutOriginal();
      } catch (error) {
        const detail =
          error instanceof Error ? error.message : 'Unknown send error';
        log(
          `Telegram standalone trade update outcome is unknown for ${channel}: ${detail}`
        );
        return {
          ok: false,
          error: 'Telegram alert delivery outcome is unknown; automatic retry was stopped to avoid duplicates.',
          retryable: false,
        };
      }
    }
    return {
      ok: false,
      error: `Original ${channel} setup message reference is missing or invalid.`,
      retryable: false,
      missingOriginal: true,
    };
  }

  try {
    return await send(original);
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Unknown send error';
    log(`Telegram trade reply outcome is unknown for ${channel}: ${detail}`);
    return {
      ok: false,
      error: 'Telegram reply delivery outcome is unknown; automatic retry was stopped to avoid duplicates.',
      retryable: false,
    };
  }
}

export function canSafelyRetryTelegramTradeUpdate(
  results: TelegramTradeDeliveryResult[]
): boolean {
  return (
    results.length > 0 &&
    results.every((result) => !result.ok && result.retryable === true)
  );
}
