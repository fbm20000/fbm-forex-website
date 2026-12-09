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
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onLinkedRef.current = onLinked;
  }, [onLinked]);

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
      <div ref={widgetRef} />
      {linking && (
        <p className="text-[11px] text-[#A8B4C4]" role="status">
          Verifying your Telegram account...
        </p>
      )}
      {error && (
        <p className="text-[11px] leading-relaxed text-[#EF4444]" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};
