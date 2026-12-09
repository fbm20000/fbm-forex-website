import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Eye,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  Sun,
  User,
  X,
} from 'lucide-react';
import { PwaInstallButton } from './PwaInstallButton';
import { UserProfile } from '../types/trading';

interface TopBarProps {
  profile: UserProfile | null;
  authReady: boolean;
  isAdmin: boolean;
  viewMode: 'public' | 'owner';
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onSetViewMode: (mode: 'public' | 'owner') => void;
  onOpenAuth: (mode: 'login' | 'signup') => void;
  onOpenShareTrade: () => void;
  onSignOut: () => Promise<void>;
}

const NAV_LINKS = [
  { href: '#trades', label: 'Shared Trades' },
  { href: '#live-chat', label: 'Live Q&A' },
  { href: '#strategy', label: 'Methodology' },
  { href: '#track-record', label: 'Track Record' },
  { href: '#socials', label: 'Socials' },
];

export const TopBar: React.FC<TopBarProps> = ({
  profile,
  authReady,
  isAdmin,
  viewMode,
  theme,
  onToggleTheme,
  onSetViewMode,
  onOpenAuth,
  onOpenShareTrade,
  onSignOut,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  return (
    <header className="sticky top-0 z-40 h-16 border-b border-[#1E2532] bg-[#090C11]/90 backdrop-blur-md transition-colors duration-200">
      <div className="max-w-[1200px] mx-auto h-full px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Wordmark */}
        <a
          href="#top"
          onClick={() => {
            setMobileNavOpen(false);
            if (viewMode === 'owner') onSetViewMode('public');
          }}
          className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#3B82F6]"
        >
          fbm forex
        </a>

        {/* Zone 2: Public Navigation OR Owner Mode Switcher */}
        {isAdmin && viewMode === 'owner' ? (
          <nav
            aria-label="Workspace mode"
            className="hidden md:flex items-center gap-2 bg-[#10141C] p-1 rounded-md border border-[#1E2532]"
          >
            <button
              type="button"
              onClick={() => onSetViewMode('owner')}
              className="px-3 py-1.5 text-xs font-semibold rounded text-white bg-[#1A2332] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Owner Studio
            </button>
            <button
              type="button"
              onClick={() => onSetViewMode('public')}
              className="px-3 py-1.5 text-xs font-medium rounded text-[#98A4B5] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Public Website
            </button>
          </nav>
        ) : (
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7"
          >
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="text-sm font-medium text-[#98A4B5] hover:text-white transition-colors whitespace-nowrap shrink-0 hover:underline underline-offset-8 decoration-[#3B82F6]"
              >
                {link.label}
              </a>
            ))}
          </nav>
        )}

        {/* Zone 3: Theme toggle + account control + mobile nav toggle */}
        <div className="flex items-center gap-2 shrink-0" ref={menuRef}>
          <PwaInstallButton />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={
              theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
            }
            title={
              theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
            }
            className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#98A4B5] hover:text-white transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6]"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-[#F59E0B]" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4 text-[#3B82F6]" aria-hidden="true" />
            )}
          </button>

          {!authReady ? (
            <div className="w-24 h-8 bg-[#131924] rounded-md animate-pulse" />
          ) : profile ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  setMenuOpen((v) => !v);
                }}
                className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-white bg-[#131924] hover:bg-[#1B2434] border border-[#243044] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="max-w-[130px] truncate">
                  @{profile.traderHandle}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[#8B97A8] transition-transform duration-150 ${
                    menuOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {menuOpen && (
                <div className="fbm-fade-in absolute right-0 mt-2 w-56 bg-[#0D1118] border border-[#253042] rounded-md shadow-xl py-1.5 z-50">
                  {isAdmin && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onSetViewMode(
                            viewMode === 'owner' ? 'public' : 'owner'
                          );
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-semibold text-[#3B82F6] hover:bg-[#151D2B] flex items-center gap-2 cursor-pointer"
                      >
                        {viewMode === 'owner' ? (
                          <>
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            Switch to Public Website
                          </>
                        ) : (
                          <>
                            <LayoutDashboard
                              className="w-3.5 h-3.5"
                              aria-hidden="true"
                            />
                            Open Owner Studio
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenShareTrade();
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-white hover:bg-[#151D2B] flex items-center gap-2 cursor-pointer"
                      >
                        <Plus
                          className="w-3.5 h-3.5 text-[#10B981]"
                          aria-hidden="true"
                        />
                        Publish Live Trade
                      </button>
                      <div className="my-1 border-t border-[#1E2532]" />
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenAuth('login');
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#C5D0DF] hover:bg-[#151D2B] flex items-center gap-2 cursor-pointer"
                  >
                    <User
                      className="w-3.5 h-3.5 text-[#8B97A8]"
                      aria-hidden="true"
                    />
                    Account &amp; VIP Status
                  </button>

                  <div className="my-1 border-t border-[#1E2532]" />

                  <button
                    type="button"
                    onClick={async () => {
                      setMenuOpen(false);
                      await onSignOut();
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#EF4444] hover:bg-[#151D2B] flex items-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                onOpenAuth('signup');
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#3B82F6] hover:bg-[#2563EB] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6]"
            >
              Register / Sign In
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setMobileNavOpen((v) => !v);
            }}
            aria-label={mobileNavOpen ? 'Close menu' : 'Open navigation menu'}
            aria-expanded={mobileNavOpen}
            className="md:hidden p-2 text-[#98A4B5] hover:text-white bg-[#131924] border border-[#243044] rounded-md transition-colors cursor-pointer"
          >
            {mobileNavOpen ? (
              <X className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Menu className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {mobileNavOpen && (
        <div className="fbm-fade-in md:hidden border-b border-[#1E2532] bg-[#090C11]/95 backdrop-blur-md px-6 py-4 space-y-2 shadow-xl">
          {isAdmin && viewMode === 'owner' ? (
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onSetViewMode('owner');
                }}
                className="py-2 text-left text-sm font-semibold text-white cursor-pointer"
              >
                Owner Studio
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onSetViewMode('public');
                }}
                className="py-2 text-left text-sm font-medium text-[#98A4B5] hover:text-white cursor-pointer"
              >
                Public Website
              </button>
            </div>
          ) : (
            <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileNavOpen(false)}
                  className="py-2 text-sm font-medium text-[#C5D0DF] hover:text-white transition-colors"
                >
                  {link.label}
                </a>
              ))}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onSetViewMode('owner');
                  }}
                  className="mt-1 pt-2 border-t border-[#1E2532] text-left text-sm font-semibold text-[#3B82F6] cursor-pointer"
                >
                  Open Owner Studio
                </button>
              )}
            </nav>
          )}
        </div>
      )}
    </header>
  );
};
