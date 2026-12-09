import React, { useEffect, useRef, useState } from 'react';
import { BellRing, X } from 'lucide-react';
import type { AlertPreferences } from '../types/trading';

interface AlertPreferencesModalProps {
  isOpen: boolean;
  isSignedIn: boolean;
  preferences: AlertPreferences;
  loadError: string | null;
  pushConfigured: boolean;
  pushSupported: boolean;
  pushSubscribed: boolean;
  pushBusy: boolean;
  pushError: string | null;
  symbols: string[];
  onClose: () => void;
  onOpenAuth: () => void;
  onSave: (preferences: AlertPreferences) => Promise<void>;
  onEnablePush: () => Promise<void>;
  onDisablePush: () => Promise<void>;
}

const ALERT_TYPES: {
  key: keyof Pick<
    AlertPreferences,
    'tradeAlerts' | 'updateAlerts' | 'liveQaAlerts' | 'economicAlerts'
  >;
  title: string;
  description: string;
}[] = [
  {
    key: 'tradeAlerts',
    title: 'New trade setups',
    description: 'When a new setup is published.',
  },
  {
    key: 'updateAlerts',
    title: 'Trade updates',
    description: 'When a tracked setup changes status or reaches a target.',
  },
  {
    key: 'liveQaAlerts',
    title: 'Live Q&A',
    description: 'When a live Q&A session opens or receives a reply.',
  },
  {
    key: 'economicAlerts',
    title: 'High-impact calendar events',
    description: 'A reminder 15 minutes before an event while the app is open.',
  },
];

export const AlertPreferencesModal: React.FC<AlertPreferencesModalProps> = ({
  isOpen,
  isSignedIn,
  preferences,
  loadError,
  pushConfigured,
  pushSupported,
  pushSubscribed,
  pushBusy,
  pushError,
  symbols,
  onClose,
  onOpenAuth,
  onSave,
  onEnablePush,
  onDisablePush,
}) => {
  const [draft, setDraft] = useState(preferences);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (isOpen) {
      setDraft(preferences);
      setError(null);
    }
  }, [isOpen, preferences]);

  useEffect(() => {
    if (!isOpen) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const focusableSelector =
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
    const focusableElements = dialog
      ? Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector))
      : [];
    focusableElements[0]?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || focusableElements.length === 0) return;
      const first = focusableElements[0];
      const last = focusableElements[focusableElements.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const toggleSymbol = (symbol: string) => {
    setDraft((current) => ({
      ...current,
      symbols: current.symbols.includes(symbol)
        ? current.symbols.filter((item) => item !== symbol)
        : [...current.symbols, symbol],
    }));
  };

  const handleSave = async () => {
    if (
      draft.quietHoursEnabled &&
      (!/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.quietHoursStart) ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.quietHoursEnd))
    ) {
      setError('Enter valid start and end times for quiet hours.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(draft);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save alert preferences.');
    } finally {
      setSaving(false);
    }
  };

  const handlePushAction = async () => {
    setError(null);
    try {
      await (pushSubscribed ? onDisablePush() : onEnablePush());
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to update background alert settings.'
      );
    }
  };

  return (
    <div
      className="fbm-backdrop fixed inset-0 z-[70] bg-black/70 p-4 flex items-center justify-center"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="alert-preferences-title"
        className="fbm-modal-panel w-full max-w-xl max-h-[90vh] overflow-y-auto bg-[#0D1118] border border-[#253042] rounded-xl shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[#1E2532]">
          <div className="flex items-start gap-3">
            <BellRing className="w-5 h-5 mt-0.5 text-[#3B82F6]" aria-hidden="true" />
            <div>
              <h2 id="alert-preferences-title" className="text-base font-bold text-white">
                Alert Preferences
              </h2>
              <p className="mt-1 text-xs text-[#8B97A8]">
                Choose which desk notifications you receive.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close alert preferences"
            className="p-1.5 text-[#8B97A8] hover:text-white rounded-md"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {!isSignedIn ? (
            <div className="rounded-lg border border-[#243044] bg-[#111824] p-4 space-y-3">
              <p className="text-sm font-semibold text-white">
                Sign in to save preferences across devices.
              </p>
              <p className="text-xs leading-relaxed text-[#A8B4C4]">
                Browser notification permission is separate. Enable it from the
                Desk Alerts menu after signing in.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAuth();
                }}
                className="px-3.5 py-2 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded-md"
              >
                Sign in or create account
              </button>
            </div>
          ) : (
            <>
              <section
                aria-labelledby="background-alerts-title"
                className="rounded-lg border border-[#243044] bg-[#111824] p-4 space-y-3"
              >
                <div>
                  <h3
                    id="background-alerts-title"
                    className="text-xs font-semibold text-white"
                  >
                    Background alerts
                  </h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#8B97A8]">
                    Receive generic public updates when the app is closed. VIP-only
                    details are never sent through browser notifications.
                  </p>
                </div>
                {!pushSupported ? (
                  <p role="status" className="text-xs text-[#F59E0B]">
                    Background notifications are not supported in this browser or
                    require HTTPS.
                  </p>
                ) : !pushConfigured ? (
                  <p role="status" className="text-xs text-[#F59E0B]">
                    Background notifications are not configured on the server yet.
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handlePushAction()}
                    disabled={pushBusy}
                    className={`px-3.5 py-2 text-xs font-semibold border rounded-md disabled:opacity-50 ${
                      pushSubscribed
                        ? 'border-[#243044] text-[#C5D0DF] hover:text-white'
                        : 'border-[#3B82F6] bg-[#3B82F6] hover:bg-[#2563EB] text-white'
                    }`}
                  >
                    {pushBusy
                      ? 'Updating…'
                      : pushSubscribed
                        ? 'Disable on this device'
                        : 'Enable on this device'}
                  </button>
                )}
                {pushError && (
                  <p role="alert" className="text-xs text-[#EF4444]">
                    {pushError}
                  </p>
                )}
              </section>

              <fieldset className="space-y-2">
                <legend className="mb-2 text-xs font-semibold text-[#C5D0DF]">
                  Alert types
                </legend>
                {ALERT_TYPES.map(({ key, title, description }) => (
                  <label
                    key={key}
                    className="flex items-start gap-3 rounded-lg border border-[#1E2532] bg-[#10141C] p-3 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={draft[key]}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          [key]: event.target.checked,
                        }))
                      }
                      className="mt-0.5 accent-[#3B82F6]"
                    />
                    <span>
                      <span className="block text-xs font-semibold text-white">
                        {title}
                      </span>
                      <span className="block mt-0.5 text-[11px] text-[#8B97A8]">
                        {description}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="mb-1 text-xs font-semibold text-[#C5D0DF]">
                  Pairs
                </legend>
                <p className="text-[11px] text-[#8B97A8]">
                  No selection means alerts for every pair.
                </p>
                {symbols.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {symbols.map((symbol) => (
                      <label
                        key={symbol}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 border rounded-md text-xs cursor-pointer ${
                          draft.symbols.includes(symbol)
                            ? 'bg-[#1D283A] border-[#3B82F6] text-white'
                            : 'bg-[#10141C] border-[#243044] text-[#A8B4C4]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={draft.symbols.includes(symbol)}
                          onChange={() => toggleSymbol(symbol)}
                          className="accent-[#3B82F6]"
                        />
                        {symbol}
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[#6E7B8F]">
                    Pair filters will be available when setups are published.
                  </p>
                )}
              </fieldset>

              {loadError && (
                <p role="status" className="text-xs text-[#F59E0B]">
                  {loadError}
                </p>
              )}

              <fieldset className="space-y-3 rounded-lg border border-[#1E2532] bg-[#10141C] p-3">
                <label className="flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.quietHoursEnabled}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        quietHoursEnabled: event.target.checked,
                      }))
                    }
                    className="accent-[#3B82F6]"
                  />
                  Enable quiet hours
                </label>
                <p className="text-[11px] text-[#8B97A8]">
                  Times use this device’s local timezone. Alerts are still
                  available in the desk feed.
                </p>
                {draft.quietHoursEnabled && (
                  <div className="grid grid-cols-2 gap-3">
                    <label className="text-[11px] text-[#8B97A8]">
                      Start
                      <input
                        type="time"
                        value={draft.quietHoursStart}
                        onChange={(event) =>
                          setDraft((current) => ({
                            ...current,
                            quietHoursStart: event.target.value,
                          }))
                        }
                        className="mt-1 block w-full bg-[#090C11] border border-[#243044] rounded-md px-2.5 py-1.5 text-xs text-white"
                      />
                    </label>
                    <label className="text-[11px] text-[#8B97A8]">
                      End
                      <input
                        type="time"
                        value={draft.quietHoursEnd}
                        onChange={(event) =>
                          setDraft((current) => ({
                            ...current,
                            quietHoursEnd: event.target.value,
                          }))
                        }
                        className="mt-1 block w-full bg-[#090C11] border border-[#243044] rounded-md px-2.5 py-1.5 text-xs text-white"
                      />
                    </label>
                  </div>
                )}
              </fieldset>
            </>
          )}

          {error && (
            <p role="alert" className="text-xs text-[#EF4444]">
              {error}
            </p>
          )}
        </div>

        {isSignedIn && (
          <div className="flex justify-end gap-2 px-5 py-4 border-t border-[#1E2532]">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-[#A8B4C4] hover:text-white border border-[#243044] rounded-md"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="px-3.5 py-2 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white rounded-md"
            >
              {saving ? 'Saving…' : 'Save preferences'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
