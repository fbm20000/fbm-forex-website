import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  CalendarDays,
  ChevronDown,
  Eye,
  LayoutDashboard,
  LogOut,
  Menu,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Share2,
  Moon,
  Sun,
  User,
  X,
} from 'lucide-react';
import { PwaInstallButton } from './PwaInstallButton';
import type { UserProfile } from '../types/trading';

interface TopBarProps {
  profile: UserProfile | null;
  authReady: boolean;
  isAdmin: boolean;
  viewMode: 'public' | 'owner';
  themeName: string;
  colorMode: 'dark' | 'light';
  themeWarning: boolean;
  onToggleColorMode: () => void;
  onSetViewMode: (mode: 'public' | 'owner') => void;
  onOpenAuth: (mode: 'login' | 'signup') => void;
  onOpenShareTrade: () => void;
  onSignOut: () => Promise<void>;
}

const NAV_LINKS = [
  { href: '#top', label: 'Overview', icon: LayoutDashboard },
  { href: '#trades', label: 'Shared Trades', icon: Activity },
  { href: '#market-calendar', label: 'Market Calendar', icon: CalendarDays },
  { href: '#live-chat', label: 'Live Q&A', icon: Share2 },
  { href: '#strategy', label: 'Methodology', icon: BookOpen },
  { href: '#track-record', label: 'Track Record', icon: BarChart3 },
  { href: '#socials', label: 'Socials', icon: Share2 },
];

const SUBSCRIBER_DASHBOARD_LINK = {
  href: '#subscriber-dashboard',
  label: 'Dashboard',
  icon: LayoutDashboard,
};

function getActiveHref(): string {
  const hash = window.location.hash;
  return [SUBSCRIBER_DASHBOARD_LINK, ...NAV_LINKS].some(
    (link) => link.href === hash
  )
    ? hash
    : '#top';
}

export const TopBar: React.FC<TopBarProps> = ({
  profile,
  authReady,
  isAdmin,
  viewMode,
  themeName,
  colorMode,
  themeWarning,
  onToggleColorMode,
  onSetViewMode,
  onOpenAuth,
  onOpenShareTrade,
  onSignOut,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeHref, setActiveHref] = useState(getActiveHref);
  const menuRef = useRef<HTMLDivElement>(null);
  const navigationLinks = useMemo(
    () =>
      profile && !isAdmin
        ? [SUBSCRIBER_DASHBOARD_LINK, ...NAV_LINKS]
        : NAV_LINKS,
    [profile, isAdmin]
  );
  const activePageTitle =
    navigationLinks.find((link) => link.href === activeHref)?.label ?? 'Overview';

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty(
      '--fbm-sidebar-width',
      sidebarCollapsed ? '76px' : '256px'
    );
    return () => {
      document.documentElement.style.removeProperty('--fbm-sidebar-width');
    };
  }, [sidebarCollapsed]);

  useEffect(() => {
    const handleHashChange = () => setActiveHref(getActiveHref());
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  useEffect(() => {
    if (profile && !isAdmin && !window.location.hash) {
      setActiveHref(SUBSCRIBER_DASHBOARD_LINK.href);
    }
  }, [profile, isAdmin]);

  useEffect(() => {
    if (viewMode !== 'public') return;
    const updateActiveSection = () => {
      const currentOffset = window.scrollY + 150;
      let nextActiveHref = '#top';
      for (const { href } of navigationLinks) {
        const section = document.querySelector<HTMLElement>(href);
        if (
          section &&
          section.getBoundingClientRect().top + window.scrollY <= currentOffset
        ) {
          nextActiveHref = href;
        }
      }
      setActiveHref(nextActiveHref);
    };
    window.addEventListener('scroll', updateActiveSection, { passive: true });
    updateActiveSection();
    return () => window.removeEventListener('scroll', updateActiveSection);
  }, [viewMode, navigationLinks]);

  const handleHome = () => {
    setMobileNavOpen(false);
    setActiveHref('#top');
    if (viewMode === 'owner') onSetViewMode('public');
  };

  const renderNavigation = (mobile = false) => (
    <nav
      aria-label={mobile ? 'Mobile primary navigation' : 'Primary navigation'}
      className="fbm-sidebar-nav"
    >
      {!mobile && <p className="fbm-nav-heading">MARKETS</p>}
      {navigationLinks.map(({ href, label, icon: Icon }) => (
        <a
          key={href}
          href={href}
          aria-current={activeHref === href ? 'page' : undefined}
          title={sidebarCollapsed && !mobile ? label : undefined}
          onClick={() => {
            setActiveHref(href);
            if (mobile) setMobileNavOpen(false);
          }}
          className={`fbm-nav-link${activeHref === href ? ' is-active' : ''}`}
        >
          <Icon aria-hidden="true" className="fbm-nav-icon" />
          <span className="fbm-nav-label">{label}</span>
        </a>
      ))}
    </nav>
  );

  const renderWorkspaceLinks = (mobile = false) =>
    isAdmin ? (
      <div className="fbm-workspace-links">
        {!mobile && <p className="fbm-nav-heading">WORKSPACE</p>}
        <button
          type="button"
          onClick={() => {
            setMobileNavOpen(false);
            onSetViewMode(viewMode === 'owner' ? 'public' : 'owner');
          }}
          className={`fbm-nav-link${viewMode === 'owner' ? ' is-active' : ''}`}
          title={sidebarCollapsed && !mobile ? 'Owner Studio' : undefined}
        >
          {viewMode === 'owner' ? (
            <Eye aria-hidden="true" className="fbm-nav-icon" />
          ) : (
            <LayoutDashboard aria-hidden="true" className="fbm-nav-icon" />
          )}
          <span className="fbm-nav-label">
            {viewMode === 'owner' ? 'Public Website' : 'Owner Studio'}
          </span>
        </button>
        {viewMode === 'owner' && (
          <button
            type="button"
            onClick={() => {
              setMobileNavOpen(false);
              onOpenShareTrade();
            }}
            className="fbm-nav-link"
            title={sidebarCollapsed && !mobile ? 'Publish Live Trade' : undefined}
          >
            <Plus aria-hidden="true" className="fbm-nav-icon" />
            <span className="fbm-nav-label">Publish Live Trade</span>
          </button>
        )}
      </div>
    ) : null;

  return (
    <>
      <aside
        className="fbm-sidebar"
        data-collapsed={sidebarCollapsed}
        aria-label="Application sidebar"
      >
        <div className="fbm-sidebar-brand">
          <a
            href="#top"
            onClick={handleHome}
            className="fbm-brand-link"
            aria-label="FBM Forex home"
          >
            <span className="fbm-brand-mark" aria-hidden="true">F</span>
            <span className="fbm-brand-wordmark">fbm forex</span>
          </a>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="fbm-sidebar-collapse"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen aria-hidden="true" />
            ) : (
              <PanelLeftClose aria-hidden="true" />
            )}
          </button>
        </div>

        {viewMode === 'public' ? renderNavigation() : (
          <div className="fbm-sidebar-owner">
            <p className="fbm-nav-heading">OWNER WORKSPACE</p>
            <div className="fbm-owner-current">
              <LayoutDashboard aria-hidden="true" className="fbm-nav-icon" />
              <span className="fbm-nav-label">Owner Studio</span>
            </div>
          </div>
        )}
        {renderWorkspaceLinks()}

        <div className="fbm-sidebar-footer">
          <span className="fbm-sidebar-footer-mark" aria-hidden="true" />
          <span className="fbm-nav-label">
            {profile ? `Signed in as @${profile.traderHandle}` : 'Public market desk'}
          </span>
        </div>
      </aside>

      <header className="fbm-topbar">
        <div className="fbm-topbar-leading">
          <button
            type="button"
            onClick={() => setMobileNavOpen((open) => !open)}
            aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileNavOpen}
            className="fbm-mobile-menu-button"
          >
            {mobileNavOpen ? (
              <X aria-hidden="true" />
            ) : (
              <Menu aria-hidden="true" />
            )}
          </button>
          <a
            href="#top"
            onClick={handleHome}
            className="fbm-mobile-wordmark"
          >
            <span className="fbm-brand-mark" aria-hidden="true">F</span>
            <span>fbm forex</span>
          </a>
          <div className="fbm-page-heading" aria-live="polite">
            <span>{viewMode === 'owner' ? 'Owner Studio' : activePageTitle}</span>
            <span className="fbm-page-heading-caption">
              {viewMode === 'owner' ? 'PRIVATE WORKSPACE' : 'CURRENCY MARKETS'}
            </span>
          </div>
        </div>

        <div className="fbm-topbar-actions" ref={menuRef}>
          <PwaInstallButton />
          <div
            className="fbm-theme-indicator"
            aria-label={
              themeWarning
                ? 'Site theme synchronization issue'
                : `Current site theme: ${themeName}`
            }
            title={
              themeWarning
                ? 'Site theme synchronization issue'
                : `Current site theme: ${themeName}`
            }
          >
            <Palette aria-hidden="true" />
            <span>{themeWarning ? 'Theme sync issue' : themeName}</span>
          </div>
          <button
            type="button"
            onClick={onToggleColorMode}
            aria-label={`Switch to ${colorMode === 'dark' ? 'light' : 'dark'} mode`}
            aria-pressed={colorMode === 'light'}
            title={`Switch to ${colorMode === 'dark' ? 'light' : 'dark'} mode`}
            className="fbm-color-mode-toggle"
          >
            {colorMode === 'dark' ? (
              <Sun aria-hidden="true" />
            ) : (
              <Moon aria-hidden="true" />
            )}
            <span>{colorMode === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          {!authReady ? (
            <div className="fbm-account-skeleton" aria-label="Loading account" />
          ) : profile ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  setMenuOpen((open) => !open);
                }}
                aria-expanded={menuOpen}
                className="fbm-account-button"
              >
                <span className="fbm-account-avatar" aria-hidden="true">
                  {profile.traderHandle.slice(0, 1).toUpperCase()}
                </span>
                <span className="fbm-account-name">@{profile.traderHandle}</span>
                <ChevronDown
                  aria-hidden="true"
                  className={`fbm-account-chevron${menuOpen ? ' is-open' : ''}`}
                />
              </button>

              {menuOpen && (
                <div className="fbm-account-menu">
                  {isAdmin && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onSetViewMode(viewMode === 'owner' ? 'public' : 'owner');
                        }}
                        className="fbm-menu-item is-accent"
                      >
                        {viewMode === 'owner' ? (
                          <Eye aria-hidden="true" />
                        ) : (
                          <LayoutDashboard aria-hidden="true" />
                        )}
                        {viewMode === 'owner' ? 'Public Website' : 'Open Owner Studio'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenShareTrade();
                        }}
                        className="fbm-menu-item"
                      >
                        <Plus aria-hidden="true" />
                        Publish Live Trade
                      </button>
                      <div className="fbm-menu-divider" />
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenAuth('login');
                    }}
                    className="fbm-menu-item"
                  >
                    <User aria-hidden="true" />
                    Account &amp; VIP Status
                  </button>
                  <div className="fbm-menu-divider" />
                  <button
                    type="button"
                    onClick={async () => {
                      setMenuOpen(false);
                      await onSignOut();
                    }}
                    className="fbm-menu-item is-danger"
                  >
                    <LogOut aria-hidden="true" />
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
              className="fbm-sign-in-button"
            >
              Sign In
            </button>
          )}
        </div>
      </header>

      {mobileNavOpen && (
        <>
          <button
            type="button"
            className="fbm-mobile-backdrop"
            aria-label="Close navigation menu"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="fbm-mobile-drawer">
            {viewMode === 'public' ? renderNavigation(true) : (
              <div className="fbm-sidebar-owner">
                <p className="fbm-nav-heading">OWNER WORKSPACE</p>
                <div className="fbm-owner-current">
                  <LayoutDashboard aria-hidden="true" className="fbm-nav-icon" />
                  <span className="fbm-nav-label">Owner Studio</span>
                </div>
              </div>
            )}
            {renderWorkspaceLinks(true)}
          </div>
        </>
      )}
    </>
  );
};
