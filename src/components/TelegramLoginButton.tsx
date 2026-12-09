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

const ID_TOKEN_TIMEOUT_MS = 10_000;
const LINK_REQUEST_TIMEOUT_MS = 15_000;

function createAbortError(): Error {
  const error = new Error('Telegram link setup was cancelled.');
  error.name = 'AbortError';
  return error;
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  signal: AbortSignal,
  timeoutMessage: string
): Promise<T> {
  let timeoutId: number | undefined;
  let abortHandler: (() => void) | undefined;

  const timeoutPromise = new Promise<T>((_, reject) => {
    timeoutId = window.setTimeout(
      () => reject(new Error(timeoutMessage)),
      timeoutMs
    );
  });
  const abortPromise = new Promise<T>((_, reject) => {
    if (signal.aborted) {
      reject(createAbortError());
      return;
    }
    abortHandler = () => reject(createAbortError());
    signal.addEventListener('abort', abortHandler, { once: true });
  });

  return Promise.race([promise, timeoutPromise, abortPromise]).finally(() => {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    if (abortHandler) signal.removeEventListener('abort', abortHandler);
  });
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
  const startingLinkRef = useRef(false);
  const [linking, setLinking] = useState(false);
  const [startingLink, setStartingLink] = useState(false);
  const [waitingForBot, setWaitingForBot] = useState(false);
  const [telegramDeepLink, setTelegramDeepLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const linkAbortRef = useRef<AbortController | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    onLinkedRef.current = onLinked;
  }, [onLinked]);

  useEffect(
    () => () => {
      linkAbortRef.current?.abort();
      linkAbortRef.current = null;
      startingLinkRef.current = false;
      pollAbortRef.current?.abort();
      pollAbortRef.current = null;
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
          setWaitingForBot(false);
          setTelegramDeepLink(null);
          setError(null);
          onLinkedRef.current(result.account);
          return;
        }
      }

      if (!controller.signal.aborted) {
        setWaitingForBot(false);
        setTelegramDeepLink(null);
        setError('This Telegram link expired. Click Connect Telegram to try again.');
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setWaitingForBot(false);
        setTelegramDeepLink(null);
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
    if (!firebaseUser || startingLinkRef.current || waitingForBot) return;

    const username = botUsername?.trim().replace(/^@+/, '');
    if (!username || !/^[a-zA-Z0-9_]{5,32}$/.test(username)) {
      setError('Telegram connection is unavailable right now. Please try again later.');
      return;
    }

    const controller = new AbortController();
    linkAbortRef.current = controller;
    startingLinkRef.current = true;
    pollAbortRef.current?.abort();
    setTelegramDeepLink(null);
    setStartingLink(true);
    setError(null);
    try {
      const token = await withTimeout(
        firebaseUser.getIdToken(),
        ID_TOKEN_TIMEOUT_MS,
        controller.signal,
        'Signing in took too long. Please try again.'
      );

      const requestController = new AbortController();
      const abortRequest = () => requestController.abort();
      controller.signal.addEventListener('abort', abortRequest, { once: true });
      const requestTimeoutId = window.setTimeout(
        abortRequest,
        LINK_REQUEST_TIMEOUT_MS
      );
      let response: Response;
      let result: {
        token?: string;
        expiresAtMs?: number;
        error?: string;
      };
      try {
        response = await fetch('/api/telegram-auth', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ action: 'create-link-token' }),
          signal: requestController.signal,
        });
        result = (await response.json()) as {
          token?: string;
          expiresAtMs?: number;
          error?: string;
        };
      } catch (err) {
        if (controller.signal.aborted) throw createAbortError();
        if (requestController.signal.aborted) {
          throw new Error(
            'Creating the Telegram link timed out. Check your connection and try again.'
          );
        }
        if (err instanceof SyntaxError) {
          throw new Error('The server returned an invalid response. Please try again.');
        }
        throw new Error(
          'Could not reach the Telegram link service. Check your connection and try again.'
        );
      } finally {
        window.clearTimeout(requestTimeoutId);
        controller.signal.removeEventListener('abort', abortRequest);
      }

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
      setTelegramDeepLink(deepLink.toString());
      setWaitingForBot(true);
      const pollController = new AbortController();
      pollAbortRef.current = pollController;
      void pollForTelegramLink(firebaseUser, result.expiresAtMs, pollController);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to create a Telegram link. Please try again.'
      );
    } finally {
      if (linkAbortRef.current === controller) {
        linkAbortRef.current = null;
        startingLinkRef.current = false;
        setStartingLink(false);
      }
    }
  };

  const cancelLinkPreparation = () => {
    const controller = linkAbortRef.current;
    linkAbortRef.current = null;
    startingLinkRef.current = false;
    controller?.abort();
    setStartingLink(false);
  };

  const cancelWaitingForBot = () => {
    pollAbortRef.current?.abort();
    pollAbortRef.current = null;
    setWaitingForBot(false);
    setTelegramDeepLink(null);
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
      {startingLink && (
        <button
          type="button"
          onClick={cancelLinkPreparation}
          className="w-full rounded-md border border-[#526174] px-3 py-2 text-xs font-semibold text-[#A8B4C4] transition-colors hover:bg-white/5"
        >
          Cancel
        </button>
      )}
      {waitingForBot && (
        <>
          {telegramDeepLink && (
            <a
              href={telegramDeepLink}
              target="_blank"
              rel="noopener noreferrer"
              className="block w-full rounded-md bg-[#168AC0] px-3 py-2 text-center text-xs font-semibold text-white transition-colors hover:bg-[#1179A9]"
            >
              Open Telegram
            </a>
          )}
          <p className="text-[11px] text-[#A8B4C4]" role="status">
            Tap Open Telegram, press Start in the bot, then return here. This link can only be used once.
          </p>
          <button
            type="button"
            onClick={cancelWaitingForBot}
            className="w-full rounded-md border border-[#526174] px-3 py-2 text-xs font-semibold text-[#A8B4C4] transition-colors hover:bg-white/5"
          >
            Stop waiting
          </button>
        </>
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
