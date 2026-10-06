import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/AuthContext";
import { getArrConfig } from "../lib/arrConfigStore";
import { useJellyseerrConnection } from "../lib/useJellyseerrConnection";
import SonarrIcon from "./sonarr/SonarrIcon";
import RadarrIcon from "./radarr/RadarrIcon";
import SearchDropdown from "./search/SearchDropdown";

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  /** Matches this route and any of its sub-routes (e.g. /library/:id under /libraries). */
  activeMatch: (path: string) => boolean;
}

const BASE_NAV_ITEMS: NavItem[] = [
  {
    to: "/",
    label: "Home",
    activeMatch: (path) => path === "/",
    icon: (
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M3 10.5 12 3l9 7.5" />
        <path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" />
      </svg>
    ),
  },
  {
    to: "/libraries",
    label: "Library",
    activeMatch: (path) => path === "/libraries" || path.startsWith("/library/"),
    icon: (
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="3" y="4" width="6" height="16" rx="1" />
        <rect x="10.5" y="4" width="6" height="16" rx="1" />
        <rect x="18" y="4" width="3" height="16" rx="1" />
      </svg>
    ),
  },
];

/** Hidden until Sonarr is configured+enabled in Settings (see arrConfigStore) — no point showing a tab for an unset-up integration. */
const SONARR_NAV_ITEM: NavItem = {
  to: "/sonarr",
  label: "Sonarr",
  activeMatch: (path) => path.startsWith("/sonarr"),
  icon: <SonarrIcon />,
};

/** Same gating as SONARR_NAV_ITEM, for Radarr. */
const RADARR_NAV_ITEM: NavItem = {
  to: "/radarr",
  label: "Radarr",
  activeMatch: (path) => path.startsWith("/radarr"),
  icon: <RadarrIcon />,
};

/**
 * Persistent left icon rail (Home / Library / Settings) plus a search field
 * that floats over each page's own content rather than occupying its own
 * header strip, wrapping every signed-in screen. "Editorial Cinema" shell:
 * thin rail in the manner of an editor's tool dock; page content (e.g.
 * Home's hero) can run all the way up to the top of the window, with
 * search layered on top of it.
 */
interface AppShellProps {
  children: ReactNode;
  /**
   * Skips main's default page padding so content (e.g. Home's hero) can
   * run flush to the top/sides of the window, underneath the floating
   * search field. The caller is then responsible for its own margins.
   */
  fullBleed?: boolean;
}

export default function AppShell({ children, fullBleed = false }: AppShellProps) {
  const { logout, session } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchTerm, setSearchTerm] = useState("");
  const [sonarrEnabled, setSonarrEnabled] = useState(false);
  const [radarrEnabled, setRadarrEnabled] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const { connection: jellyseerrConnection } = useJellyseerrConnection();
  // Home is the app's root destination — there's nothing meaningful within
  // the app to go back to from there, so the back button is hidden there.
  const showBackButton = location.pathname !== "/";
  // Settings has no use for a global media search (it's a self-contained
  // menu/subsection flow), so just the search field is hidden there — the
  // back button above still applies normally. Sonarr/Radarr screens are
  // hidden for the same reason: they're searching that integration's own
  // list (see each screen's own search field), not the Jellyfin library
  // this bar queries, so showing both would be confusing with no shared
  // behavior.
  const hideSearch =
    location.pathname === "/settings" ||
    location.pathname.startsWith("/sonarr") ||
    location.pathname.startsWith("/radarr");
  const navItems = [
    ...BASE_NAV_ITEMS,
    ...(sonarrEnabled ? [SONARR_NAV_ITEM] : []),
    ...(radarrEnabled ? [RADARR_NAV_ITEM] : []),
  ];

  useEffect(() => {
    // Re-checked on every route change (cheap — one local JSON read, no
    // network) rather than once at mount, so toggling the setting in
    // Settings and navigating away makes the tab appear/disappear
    // immediately without a full app reload.
    getArrConfig()
      .then((config) => {
        setSonarrEnabled(config.sonarr?.enabled ?? false);
        setRadarrEnabled(config.radarr?.enabled ?? false);
      })
      .catch(() => {
        setSonarrEnabled(false);
        setRadarrEnabled(false);
      });
  }, [location.pathname]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    setSearchTerm(location.pathname === "/search" ? params.get("q") ?? "" : "");
    setDropdownOpen(false);
  }, [location]);

  // Closes the live-results dropdown on an outside click or Escape — the
  // dropdown itself stops propagation on its own clicks (see
  // SearchDropdown's onMouseDown), so this only ever fires for a genuine
  // click elsewhere in the window.
  useEffect(() => {
    if (!dropdownOpen) return;
    function handlePointerDown(e: MouseEvent) {
      if (!searchContainerRef.current?.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setDropdownOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [dropdownOpen]);

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    const term = searchTerm.trim();
    if (term) {
      navigate(`/search?q=${encodeURIComponent(term)}`);
      setDropdownOpen(false);
    }
  }

  async function handleLogout() {
    await logout();
    navigate("/servers", { replace: true });
  }

  return (
    <div className="flex h-full overflow-hidden bg-surface">
      {/* bg-surface here (not just on the rail/titlebar individually) matters
          specifically at the main column's rounded top-left corner: that
          corner's bounding box starts exactly where the rail and titlebar
          end, so the sliver the curve reveals isn't painted by either of
          them — without a background here it fell through to body's own
          (darker) bg-bg, showing up as a stray dark notch right at the
          rounded corner instead of a clean card edge. */}
      {/* Left icon rail */}
      {/* No border-r here — it used to draw this edge, but being a flat
          line running the rail's full height, it cut straight through the
          main column's rounded top-left corner instead of bending with the
          arc (two separate elements' borders can't share one curve). The
          main column's own border-l (below) draws this entire edge now,
          straight for most of its length and curving only at the top. */}
      <nav className="flex h-full w-16 flex-shrink-0 flex-col items-center bg-surface py-4.5">
        <div className="flex flex-1 flex-col gap-1.5">
          {navItems.map((item) => {
            const active = item.activeMatch(location.pathname);
            return (
              <Link
                key={item.to}
                to={item.to}
                title={item.label}
                aria-current={active ? "page" : undefined}
                className={`flex h-11 w-11 items-center justify-center rounded-[10px] transition-colors ${
                  active ? "bg-accent/15 text-accent" : "text-text-muted hover:bg-white/5 hover:text-text"
                }`}
              >
                {item.icon}
              </Link>
            );
          })}
        </div>
        <div className="flex flex-col items-center gap-1.5">
          <Link
            to="/settings"
            title="Settings"
            aria-current={location.pathname === "/settings" ? "page" : undefined}
            className={`flex h-11 w-11 items-center justify-center rounded-[10px] transition-colors ${
              location.pathname === "/settings"
                ? "bg-accent/15 text-accent"
                : "text-text-muted hover:bg-white/5 hover:text-text"
            }`}
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </Link>
          <button
            onClick={handleLogout}
            title="Sign out"
            className="mt-1.5 flex h-9 w-9 items-center justify-center rounded-full bg-surface-raised text-text-muted transition-colors hover:text-accent"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M16 17l5-5-5-5" />
              <path d="M21 12H9" />
              <path d="M13 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7" />
            </svg>
          </button>
        </div>
      </nav>

      {/* Main column: search (and, on most screens, a back button) floats
          over the content as its own layer, rather than reserving a header
          strip, so page content (e.g. Home's hero) can run flush to the
          top of the window. Its own bg-bg + rounded top-left corner reads
          as a card inset into the titlebar+rail frame (both bg-surface,
          deliberately borderless against each other, see App.css's
          .titlebar) — only the top-left corner is rounded since that's the
          one inner corner the frame actually wraps; the other three sit
          flush against the titlebar, the rail, or the window's own edge.

          border-t and border-l are both this column's own, not the rail's
          former border-r (removed — see the rail's own comment): a border
          only curves around a rounded corner where two of the SAME
          element's own sides meet, so a neighboring element's flat border
          can never bend with this one's radius. border-l alone now draws
          the entire rail/content seam, straight for most of its height and
          curving only where it meets border-t at the rounded corner. */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-tl-2xl border-t border-l border-border bg-bg">
        <div className="absolute left-8 top-5 z-10 flex w-full max-w-[420px] items-center gap-2.5">
          {showBackButton && (
            <button
              onClick={() => navigate(-1)}
              title="Back"
              aria-label="Go back"
              className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-white/10 hover:text-text"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>
          )}
          {!hideSearch && (
            <div ref={searchContainerRef} className="relative min-w-0 flex-1">
              <form onSubmit={handleSearchSubmit}>
                <div className="flex items-center gap-2.5 rounded-[10px] border border-border bg-surface/80 px-3.5 py-2.5 shadow-lg shadow-black/20 backdrop-blur-md transition-colors focus-within:border-accent/60">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0 text-text-muted">
                    <circle cx="11" cy="11" r="7" />
                    <path d="M21 21l-4.3-4.3" />
                  </svg>
                  <input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.currentTarget.value)}
                    onFocus={() => setDropdownOpen(true)}
                    placeholder="Search movies, shows, people…"
                    className="w-full bg-transparent text-sm text-text placeholder:text-text-muted outline-none"
                  />
                </div>
              </form>
              {dropdownOpen && searchTerm.trim() && session && (
                <SearchDropdown
                  api={session.api}
                  userId={session.userId}
                  query={searchTerm}
                  jellyseerrConnection={jellyseerrConnection}
                  onNavigate={() => setDropdownOpen(false)}
                />
              )}
            </div>
          )}
        </div>
        <main
          className={`min-w-0 flex-1 overflow-y-auto overflow-x-hidden ${
            // The back button/search row floats at top-5 and is ~44px tall,
            // so a plain pt-6 (24px) leaves its content sitting underneath
            // it. pt-20 (80px) clears it with room to spare. fullBleed
            // screens (Home) place their own content below it manually.
            fullBleed ? "" : "px-8 pb-8 pt-20"
          }`}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
