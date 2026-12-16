export interface VipRevocationTarget {
  telegramUserId?: string;
  inviteLink?: string;
  previousNotificationSent?: boolean;
  alreadyProcessed?: boolean;
  removalStatus?: VipTelegramRemovalStatus;
  inviteRevoked?: boolean;
  joinRequestCleared?: boolean;
}

export type VipTelegramRemovalStatus = 'PENDING' | 'REMOVED' | 'FAILED';

export interface VipRevocationOutcome {
  telegramRemovalStatus: VipTelegramRemovalStatus;
  telegramRemovalError?: string;
  telegramInviteRevoked: boolean;
  telegramJoinRequestCleared: boolean;
  notificationSent: boolean;
}

export interface VipRevocationResult extends VipRevocationOutcome {
  websiteRevoked: true;
  telegramRemoved: boolean;
  resultSaved: boolean;
  resultPersistenceError?: string;
  notificationError?: string;
}

export interface VipRevocationStore {
  revokeWebsiteAccess(uid: string): Promise<VipRevocationTarget>;
  saveTelegramOutcome(
    uid: string,
    outcome: VipRevocationOutcome
  ): Promise<void>;
}

export interface TelegramApiResult<T> {
  ok: boolean;
  result?: T;
  description?: string;
}

interface TelegramBotMember {
  status?: string;
  can_restrict_members?: boolean;
  can_invite_users?: boolean;
}

export interface VipRevocationTelegramClient {
  getBot(): Promise<TelegramApiResult<{ id: number }>>;
  getChatMember(
    chatId: string,
    userId: number
  ): Promise<TelegramApiResult<TelegramBotMember>>;
  declineChatJoinRequest(
    chatId: string,
    userId: number
  ): Promise<TelegramApiResult<unknown>>;
  banChatMember(
    chatId: string,
    userId: number
  ): Promise<TelegramApiResult<unknown>>;
  revokeChatInviteLink(
    chatId: string,
    inviteLink: string
  ): Promise<TelegramApiResult<unknown>>;
  sendRemovalNotification(
    userId: number
  ): Promise<TelegramApiResult<unknown>>;
}

function isNoPendingJoinRequest(description: string): boolean {
  return /HIDE_REQUESTER_MISSING|JOIN_REQUEST_NOT_FOUND|no pending join request/i.test(
    description
  );
}

function failureDescription(
  result: TelegramApiResult<unknown>,
  fallback: string
): string {
  return result.description?.trim().slice(0, 180) || fallback;
}

export async function revokeVipMembership(
  uid: string,
  chatId: string | undefined,
  store: VipRevocationStore,
  telegram: VipRevocationTelegramClient | undefined
): Promise<VipRevocationResult> {
  const target = await store.revokeWebsiteAccess(uid);
  if (target.alreadyProcessed) {
    const pending = target.removalStatus === 'PENDING';
    return {
      websiteRevoked: true,
      telegramRemoved: target.removalStatus === 'REMOVED',
      telegramRemovalStatus: target.removalStatus ?? 'PENDING',
      ...(pending
        ? { telegramRemovalError: 'Telegram removal is already in progress.' }
        : {}),
      telegramInviteRevoked: target.inviteRevoked === true,
      telegramJoinRequestCleared: target.joinRequestCleared === true,
      notificationSent: target.previousNotificationSent === true,
      resultSaved: true,
    };
  }
  const errors: string[] = [];
  const rawTelegramUserId = target.telegramUserId;
  const parsedTelegramUserId =
    rawTelegramUserId && /^\d+$/.test(rawTelegramUserId)
      ? Number(rawTelegramUserId)
      : NaN;
  const telegramUserId = Number.isSafeInteger(parsedTelegramUserId)
    ? parsedTelegramUserId
    : undefined;
  const hasInviteLink = Boolean(target.inviteLink);
  let telegramRemoved = false;
  let telegramInviteRevoked = !hasInviteLink;
  let telegramJoinRequestCleared = false;
  let notificationSent = target.previousNotificationSent === true;
  let notificationError: string | undefined;

  if (!telegramUserId) {
    errors.push(
      'No verified Telegram account is linked to this VIP membership.'
    );
  }
  if (!chatId) {
    errors.push('The VIP Telegram channel is not configured.');
  } else if (!telegram) {
    errors.push('The Telegram bot is not configured.');
  } else if (telegramUserId || hasInviteLink) {
    let botId: number | undefined;
    try {
      const bot = await telegram.getBot();
      if (bot.ok && Number.isSafeInteger(bot.result?.id)) {
        botId = bot.result!.id;
      } else {
        errors.push(
          failureDescription(bot, 'Unable to verify the Telegram bot identity.')
        );
      }
    } catch {
      errors.push('Unable to verify the Telegram bot identity.');
    }

    if (botId !== undefined) {
      let botMember: TelegramBotMember | undefined;
      try {
        const member = await telegram.getChatMember(chatId, botId);
        if (member.ok && member.result) {
          botMember = member.result;
        } else {
          errors.push(
            failureDescription(
              member,
              'Unable to verify the bot administrator permissions in the VIP channel.'
            )
          );
        }
      } catch {
        errors.push(
          'Unable to verify the bot administrator permissions in the VIP channel.'
        );
      }

      if (botMember) {
        const isCreator = botMember.status === 'creator';
        const isAdministrator = botMember.status === 'administrator';
        const canRestrictMembers =
          isCreator ||
          (isAdministrator && botMember.can_restrict_members === true);
        const canManageInvites =
          isCreator ||
          (isAdministrator && botMember.can_invite_users === true);

        if (!isCreator && !isAdministrator) {
          errors.push(
            'The Telegram bot must be an administrator in the VIP channel.'
          );
        } else {
          if (telegramUserId) {
            try {
              const decline = await telegram.declineChatJoinRequest(
                chatId,
                telegramUserId
              );
              if (
                decline.ok ||
                isNoPendingJoinRequest(decline.description || '')
              ) {
                telegramJoinRequestCleared = true;
              } else {
                errors.push(
                  `Could not decline the pending Telegram join request: ${failureDescription(
                    decline,
                    'Telegram rejected the request.'
                  )}`
                );
              }
            } catch {
              errors.push(
                'Could not decline the pending Telegram join request.'
              );
            }

            if (!canRestrictMembers) {
              errors.push(
                'The Telegram bot needs the can_restrict_members administrator permission to remove members.'
              );
            } else {
              try {
                const ban = await telegram.banChatMember(
                  chatId,
                  telegramUserId
                );
                if (ban.ok) {
                  telegramRemoved = true;
                } else {
                  errors.push(
                    `Telegram could not remove the member: ${failureDescription(
                      ban,
                      'banChatMember was rejected.'
                    )}`
                  );
                }
              } catch {
                errors.push(
                  'Telegram could not remove the member because the request failed or timed out.'
                );
              }
            }
          }

          if (hasInviteLink) {
            if (!canManageInvites) {
              errors.push(
                'The Telegram bot needs the can_invite_users administrator permission to revoke VIP invite links.'
              );
            } else {
              try {
                const invite = await telegram.revokeChatInviteLink(
                  chatId,
                  target.inviteLink!
                );
                if (invite.ok) {
                  telegramInviteRevoked = true;
                } else {
                  errors.push(
                    `Telegram could not revoke the VIP invite link: ${failureDescription(
                      invite,
                      'revokeChatInviteLink was rejected.'
                    )}`
                  );
                }
              } catch {
                errors.push(
                  'Telegram could not revoke the VIP invite link because the request failed or timed out.'
                );
              }
            }
          }
        }
      }
    }
  }

  if (
    telegramRemoved &&
    telegramUserId &&
    telegram &&
    !notificationSent
  ) {
    try {
      const notification = await telegram.sendRemovalNotification(
        telegramUserId
      );
      notificationSent = notification.ok;
      if (!notification.ok) {
        notificationError = failureDescription(
          notification,
          'The member was removed, but Telegram could not deliver the notification.'
        );
      }
    } catch {
      notificationError =
        'The member was removed, but Telegram could not deliver the notification.';
    }
  }

  const outcome: VipRevocationOutcome = {
    telegramRemovalStatus: telegramRemoved ? 'REMOVED' : 'FAILED',
    telegramRemovalError: errors.length
      ? Array.from(new Set(errors)).join(' ').slice(0, 500)
      : undefined,
    telegramInviteRevoked,
    telegramJoinRequestCleared,
    notificationSent,
  };
  let resultSaved = true;
  let resultPersistenceError: string | undefined;
  try {
    await store.saveTelegramOutcome(uid, outcome);
  } catch {
    resultSaved = false;
    resultPersistenceError =
      'Telegram removal results could not be saved. Retry from the owner dashboard.';
  }

  return {
    websiteRevoked: true,
    telegramRemoved,
    ...outcome,
    resultSaved,
    ...(resultPersistenceError ? { resultPersistenceError } : {}),
    ...(notificationError ? { notificationError } : {}),
  };
}
