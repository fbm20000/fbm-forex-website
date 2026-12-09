import React, { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import type { TelegramLinkedAccount } from '../types/trading';

interface TelegramWidgetUser {
  id: number;
  auth_date: number;
  hash: string;
  [key: string]: unknown;
}

interface TelegramLoginButtonProps {
  botUsername: string | null;
  firebaseUser: User | null;
  onLinked: (account: TelegramLinkedAccount) => void;
}

declare global {
  interface Window {
    onFbmTelegramAuth?: (user: TelegramWidgetUser) => void;
  }
}

export const TelegramLoginButton: React.FC<TelegramLoginButtonProps> = ({
  botUsername,
  firebaseUser,
  onLinked,
}) => {
  const widgetRef = useRef<HTMLDivElement>(null);
  const onLinkedRef = useRef(onLinked);
  const busyRef = useRef(false);
  const [linking, setLinking] = useState(false);
  const [startingLink, setStartingLink] = useState(false);
  const [waitingForBot, setWaitingForBot] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    onLinkedRef.current = onLinked;
  }, [onLinked]);

  useEffect(
    () => () => {
      pollAbortRef.current?.abort();
    },
    []
  );

  const pollForTelegramLink = async (
    user: User,
    expiresAtMs: number,
    controller: AbortController
  ) => {
    try {
      while (
        !controller.signal.aborted &&
        Date.now() < expiresAtMs
      ) {
        await new Promise((resolve) => window.setTimeout(resolve, 3000));
        if (controller.signal.aborted) return;

        const token = await user.getIdToken();
        const response = await fetch('/api/telegram-auth', {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const result = (await response.json()) as {
          account?: TelegramLinkedAccount | null;
          error?: string;
        };
        if (!response.ok) {
          throw new Error(result.error || 'Unable to check Telegram linking status.');
        }
        if (result.account) {
          onLinkedRef.current(result.account);
          return;
        }
      }

      if (!controller.signal.aborted) {
        setWaitingForBot(false);
        setError('This Telegram link expired. Click Connect Telegram to try again.');
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setWaitingForBot(false);
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to check Telegram linking status.'
        );
      }
    } finally {
      if (pollAbortRef.current === controller) {
        pollAbortRef.current = null;
      }
    }
  };

  const handleConnectTelegram = async () => {
    if (!firebaseUser || startingLink || waitingForBot) return;

    const username = botUsername?.trim().replace(/^@+/, '');
    if (!username || !/^[a-zA-Z0-9_]{5,32}$/.test(username)) {
      setError('Telegram connection is unavailable right now. Please try again later.');
      return;
    }

    const popup = window.open('about:blank', '_blank');
    if (!popup) {
      setError('Allow pop-ups to open the Telegram bot and connect your account.');
      return;
    }
    popup.opener = null;
    pollAbortRef.current?.abort();
    setStartingLink(true);
    setError(null);
    try {
      const token = await firebaseUser.getIdToken();
      const response = await fetch('/api/telegram-auth', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'create-link-token' }),
      });
      const result = (await response.json()) as {
        token?: string;
        expiresAtMs?: number;
        error?: string;
      };
      if (
        !response.ok ||
        typeof result.token !== 'string' ||
        !/^[A-Za-z0-9_-]{43}$/.test(result.token) ||
        typeof result.expiresAtMs !== 'number' ||
        result.expiresAtMs <= Date.now()
      ) {
        throw new Error(result.error || 'Unable to create a Telegram link.');
      }

      const deepLink = new URL(`https://t.me/${username}`);
      deepLink.searchParams.set('start', `link_${result.token}`);
      popup.location.replace(deepLink.toString());

      setWaitingForBot(true);
      const controller = new AbortController();
      pollAbortRef.current = controller;
      void pollForTelegramLink(firebaseUser, result.expiresAtMs, controller);
    } catch (err) {
      popup.close();
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to create a Telegram link. Please try again.'
      );
    } finally {
      setStartingLink(false);
    }
  };

  useEffect(() => {
    const username = botUsername?.trim().replace(/^@+/, '');
    const container = widgetRef.current;
    if (!username || !firebaseUser || !container) return;

    const callbackName = 'onFbmTelegramAuth';
    const script = document.createElement('script');
    const handleTelegramAuth = async (widgetUser: TelegramWidgetUser) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setLinking(true);
      setError(null);
      try {
        const token = await firebaseUser.getIdToken();
        const response = await fetch('/api/telegram-auth', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(widgetUser),
        });
        const result = (await response.json()) as {
          account?: TelegramLinkedAccount;
          error?: string;
        };
        if (!response.ok || !result.account) {
          throw new Error(result.error || 'Unable to link your Telegram account.');
        }
        onLinkedRef.current(result.account);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to link your Telegram account. Please try again.'
        );
      } finally {
        busyRef.current = false;
        setLinking(false);
      }
    };

    window[callbackName] = handleTelegramAuth;
    script.async = true;
    script.src = 'https://telegram.org/js/telegram-widget.js?22';
    script.dataset.telegramLogin = username;
    script.dataset.size = 'medium';
    script.dataset.onauth = `${callbackName}(user)`;
    script.dataset.requestAccess = 'write';
    script.onerror = () => {
      setError('Telegram sign-in could not be loaded. Please try again later.');
    };
    container.replaceChildren(script);

    return () => {
      if (window[callbackName] === handleTelegramAuth) {
        delete window[callbackName];
      }
      container.replaceChildren();
    };
  }, [botUsername, firebaseUser]);

  if (!firebaseUser) {
    return (
      <p className="text-[11px] leading-relaxed text-[#A8B4C4]">
        Sign in with Google first, then connect your Telegram account here.
      </p>
    );
  }

  if (!botUsername) {
    return (
      <p className="text-[11px] leading-relaxed text-[#F59E0B]">
        Telegram connection is unavailable right now. Please try again later.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => void handleConnectTelegram()}
        disabled={startingLink || waitingForBot}
        className="w-full rounded-md bg-[#229ED9] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#168AC0] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {startingLink
          ? 'Preparing Telegram link...'
          : waitingForBot
            ? 'Waiting for Telegram...'
            : 'Connect Telegram'}
      </button>
      {waitingForBot && (
        <p className="text-[11px] text-[#A8B4C4]" role="status">
          Press Start in the Telegram bot, then return here. This link can only be used once.
        </p>
      )}
      {linking && (
        <p className="text-[11px] text-[#A8B4C4]" role="status">
          Verifying your Telegram account...
        </p>
      )}
      <div className="space-y-1">
        <p className="text-[10px] text-[#6E7B8F]">
          Legacy Login Widget fallback
        </p>
        <div ref={widgetRef} />
      </div>
      {error && (
        <p className="text-[11px] leading-relaxed text-[#EF4444]" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};
