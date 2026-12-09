import React, { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const isIosDevice =
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

export const PwaInstallButton: React.FC = () => {
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showIosInstructions, setShowIosInstructions] = useState(false);
  const [installError, setInstallError] = useState(false);

  useEffect(() => {
    const standaloneQuery = window.matchMedia('(display-mode: standalone)');
    setIsInstalled(standaloneQuery.matches);

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
    };
    const handleDisplayModeChange = (event: MediaQueryListEvent) => {
      setIsInstalled(event.matches);
    };

    window.addEventListener(
      'beforeinstallprompt',
      handleBeforeInstallPrompt as EventListener
    );
    window.addEventListener('appinstalled', handleAppInstalled);
    standaloneQuery.addEventListener('change', handleDisplayModeChange);

    return () => {
      window.removeEventListener(
        'beforeinstallprompt',
        handleBeforeInstallPrompt as EventListener
      );
      window.removeEventListener('appinstalled', handleAppInstalled);
      standaloneQuery.removeEventListener('change', handleDisplayModeChange);
    };
  }, []);

  if (isInstalled || (!isIosDevice && !installPrompt)) return null;

  const handleInstall = async () => {
    setInstallError(false);
    if (!installPrompt) {
      setShowIosInstructions((visible) => !visible);
      return;
    }

    try {
      await installPrompt.prompt();
      await installPrompt.userChoice;
      setInstallPrompt(null);
    } catch (error) {
      console.error('Unable to open the app installation prompt.', error);
      setInstallError(true);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={handleInstall}
        aria-label={isIosDevice ? 'How to install fbm forex' : 'Install fbm forex'}
        aria-expanded={isIosDevice ? showIosInstructions : undefined}
        title={isIosDevice ? 'How to install fbm forex' : 'Install fbm forex'}
        className="inline-flex items-center justify-center gap-2 h-8 px-2 rounded-md bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#98A4B5] hover:text-white transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6]"
      >
        {isIosDevice ? (
          <Share className="w-4 h-4" aria-hidden="true" />
        ) : (
          <Download className="w-4 h-4" aria-hidden="true" />
        )}
        <span className="hidden lg:inline text-xs font-medium">Install</span>
      </button>

      {showIosInstructions && (
        <div
          role="status"
          className="absolute right-0 top-full z-50 mt-2 w-72 rounded-lg border border-[#253042] bg-[#0D1118] p-4 text-sm text-[#C5D0DF] shadow-xl"
        >
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="font-semibold text-white">Install fbm forex</h2>
            <button
              type="button"
              onClick={() => setShowIosInstructions(false)}
              aria-label="Close install instructions"
              className="rounded p-1 text-[#98A4B5] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <p>
            In Safari, tap <strong className="text-white">Share</strong>, choose{' '}
            <strong className="text-white">Add to Home Screen</strong>, then
            tap <strong className="text-white">Add</strong>.
          </p>
        </div>
      )}

      {installError && (
        <p role="status" className="absolute right-0 top-full z-50 mt-2 w-64 text-xs text-[#FCA5A5]">
          The install prompt could not be opened. Try your browser menu to
          install this app.
        </p>
      )}
    </div>
  );
};
