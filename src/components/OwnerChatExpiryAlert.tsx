import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Clock, Plus, XOctagon } from 'lucide-react';
import { LiveChatSession } from '../types/trading';

interface OwnerChatExpiryAlertProps {
  expiredSessions: LiveChatSession[];
  onExtendSession: (session: LiveChatSession, extraMinutes: number) => Promise<void>;
  onEndSession: (session: LiveChatSession) => Promise<void>;
  onOpenOwnerChatTab: () => void;
}

function playDeskBellChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [659.25, 880];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.36);
    });
  } catch {
    // Ignore autoplay restrictions cleanly
  }
}

export const OwnerChatExpiryAlert: React.FC<OwnerChatExpiryAlertProps> = ({
  expiredSessions,
  onExtendSession,
  onEndSession,
  onOpenOwnerChatTab,
}) => {
  const [customMins, setCustomMins] = useState('10');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const chimedKeysRef = useRef<Set<string>>(new Set());

  const activeAlertSession = expiredSessions[0] ?? null;

  useEffect(() => {
    if (!activeAlertSession) return;
    const key = `${activeAlertSession.id}_${activeAlertSession.expiresAtMs}`;
    if (!chimedKeysRef.current.has(key)) {
      chimedKeysRef.current.add(key);
      playDeskBellChime();
    }
  }, [activeAlertSession]);

  if (!activeAlertSession) return null;

  const handleExtend = async (mins: number) => {
    const valid = Math.max(1, Math.min(240, Math.round(mins)));
    setBusyAction(`ext-${valid}`);
    try {
      await onExtendSession(activeAlertSession, valid);
    } finally {
      setBusyAction(null);
    }
  };

  const handleEnd = async () => {
    setBusyAction('end');
    try {
      await onEndSession(activeAlertSession);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="owner-chat-expiry-title"
      className="fbm-modal-panel fbm-admin-dialog-panel fixed bottom-5 right-5 z-50 w-[calc(100vw-2.5rem)] max-w-md bg-[#0D1118] border border-[#F59E0B]/60 rounded-lg shadow-2xl p-5 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#F59E0B]">
            <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            <span>Owner Timer Alert · 00:00 Reached</span>
          </div>
          <h3
            id="owner-chat-expiry-title"
            className="text-base font-bold text-white"
          >
            {activeAlertSession.title}
          </h3>
          <p className="text-xs text-[#A8B4C4] leading-relaxed">
            Your scheduled {activeAlertSession.durationMinutes}-minute live Q&amp;A
            window has ended. Users currently see a waiting alert—extend the room
            or close it now.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenOwnerChatTab}
          className="text-xs font-medium text-[#3B82F6] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          Open Desk
        </button>
      </div>

      <div className="space-y-2.5 pt-2 border-t border-[#1E2532]">
        <div className="flex items-center gap-1.5 text-[11px] text-[#8B97A8]">
          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Quick Extend Live Session</span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {[5, 10, 20].map((mins) => (
            <button
              key={mins}
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleExtend(mins)}
              className="inline-flex items-center justify-center gap-1 py-2 px-3 text-xs font-semibold bg-[#131924] hover:bg-[#1B2434] border border-[#2C3A52] text-white rounded-md transition-colors cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5 text-[#10B981]" aria-hidden="true" />
              {busyAction === `ext-${mins}` ? '...' : `+${mins} min`}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="number"
            min={1}
            max={240}
            value={customMins}
            onChange={(e) => setCustomMins(e.target.value)}
            aria-label="Custom extension minutes"
            className="w-24 bg-[#131924] border border-[#1E2532] focus:border-[#3B82F6] rounded-md px-2.5 py-2 text-xs font-mono tabular-nums text-white outline-none"
          />
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleExtend(Number(customMins) || 10)}
            className="flex-1 py-2 px-3 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            Extend Custom (min)
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleEnd}
            className="inline-flex items-center gap-1.5 py-2 px-3 text-xs font-semibold bg-[#EF4444] hover:bg-[#DC2626] text-white rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <XOctagon className="w-3.5 h-3.5" aria-hidden="true" />
            {busyAction === 'end' ? 'Ending...' : 'End Chat'}
          </button>
        </div>
      </div>
    </div>
  );
};
