import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, Outlet, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { useAuth } from "../lib/AuthContext";
import { useAniList } from "../lib/AniListContext";
import { getArrConfig, subscribeArrConfig } from "../lib/arrConfigStore";
import type { ArrConfig } from "../lib/arrConfigStore";
import { FullBleedContext } from "../lib/FullBleedContext";
import { PageLoadingContext } from "../lib/PageLoadingContext";
import SonarrIcon from "./sonarr/SonarrIcon";
import RadarrIcon from "./radarr/RadarrIcon";
import SeerrIcon from "./seerr/SeerrIcon";
import AniListPanels, { AniListButton } from "./anilist/AniListPanels";
import OverlayScrollbar from "./ui/OverlayScrollbar";
import { useSlidingIndicator } from "./ui/useSlidingIndicator";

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
 * Hidden until Seerr is configured+enabled (same gating as Sonarr/Radarr).
 * Unlike those two, Seerr's own discovery/request-creation flow stays
 * folded into the search bar (see useArrConnection's doc comment) — this
 * tab is only for managing requests already made, which is a distinct
 * list/table workflow that doesn't fit inside search.
 */
const REQUESTS_NAV_ITEM: NavItem = {
  to: "/requests",
  label: "Requests",
  activeMatch: (path) => path.startsWith("/requests"),
  icon: <SeerrIcon />,
};

/**
 * System health (Sonarr/Radarr) plus Prowlarr indexer status, stacked
 * together on one screen (see MaintenanceScreen). Gated on any one of the
 * three being configured+enabled, not all — it's useful the moment one of
 * them is connected. Wrench icon (not a bell) since this is upkeep/status,
 * not a push-notification feed — the Settings nav item just below already
 * owns the gear glyph, so this deliberately isn't gear-shaped. Path is
 * Lucide's "wrench" icon (ISC license, lucide.dev) rather than a hand-drawn
 * one — freehand wrench paths at this size kept coming out misshapen.
 */
const MAINTENANCE_NAV_ITEM: NavItem = {
  to: "/maintenance",
  label: "Maintenance",
  activeMatch: (path) => path.startsWith("/maintenance"),
  icon: (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
    </svg>
  ),
};

/**
 * Persistent left icon rail (Home / Library / Settings) plus a search field
 * that floats over each page's own content rather than occupying its own
 * header strip. "Editorial Cinema" shell: thin rail in the manner of an
 * editor's tool dock; page content (e.g. Home's hero) can run all the way
 * up to the top of the window, with search layered on top of it.
 *
 * Mounted exactly once as a layout route (see App.tsx) wrapping every
 * signed-in screen via <Outlet/>, rather than instantiated fresh inside
 * each screen as it used to be — a screen-owned <AppShell> remounted this
 * entire rail+search-bar chrome on every navigation, which dropped the
 * search input's focus/cursor position on every keystroke once the search
 * bar started navigating live (see useFullBleed.ts for the follow-on
 * problem that split out of fixing this: fullBleed used to be a plain
 * prop a screen passed to its own <AppShell>, which no longer works now
 * that AppShell doesn't wrap individual screens).
 */
export default function AppShell() {
  const { logout } = useAuth();
  const { setPanel: setAniListPanel } = useAniList();
  const navigate = useNavigate();
  const location = useLocation();
  // The AniList button and its panels live on Home only.
  const onHome = location.pathname === "/";
  const navigationType = useNavigationType();
  const [searchTerm, setSearchTerm] = useState("");
  // The search bar sits collapsed to its icon until opened. It also stays
  // open whenever it holds a term (see searchExpanded), so the results'
  // query never vanishes just because focus moved into the results.
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchExpanded = searchOpen || searchTerm !== "";
  const [sonarrEnabled, setSonarrEnabled] = useState(false);
  const [radarrEnabled, setRadarrEnabled] = useState(false);
  const [seerrEnabled, setSeerrEnabled] = useState(false);
  const [prowlarrEnabled, setProwlarrEnabled] = useState(false);
  const [fullBleed, setFullBleed] = useState(false);
  // Driven by the current screen's PageReveal (see usePageLoading).
  const [pageLoading, setPageLoading] = useState(false);
  // Where to return to when the search box is cleared — captured the moment
  // the user starts typing from a non-/search screen, so clearing the box
  // lands them back where they were instead of on an empty /search page.
  const returnToRef = useRef<string | null>(null);
  // Remembers each page's scroll offset (keyed on pathname+search) so
  // navigating back (browser/back-button POP) restores it instead of
  // landing at the top like a fresh visit (PUSH/REPLACE) does.
  const scrollPositionsRef = useRef(new Map<string, number>());
  const scrollKey = `${location.pathname}${location.search}`;
  // One highlight per rail group (see .nav-indicator in App.css).
  const navMainRef = useRef<HTMLDivElement>(null);
  const navMainIndicatorRef = useRef<HTMLDivElement>(null);
  const navBottomRef = useRef<HTMLDivElement>(null);
  const navBottomIndicatorRef = useRef<HTMLDivElement>(null);
  // Home is the app's root destination — there's nothing meaningful within
  // the app to go back to from there, so the back button is hidden there.
  const showBackButton = location.pathname !== "/";
  // Settings has no use for a global media search (it's a self-contained
  // menu/subsection flow), so just the search field is hidden there — the
  // back button above still applies normally. Sonarr/Radarr screens are
  // hidden for the same reason: they're searching that integration's own
  // list (see each screen's own search field), not the Jellyfin library
  // this bar queries, so showing both would be confusing with no shared
  // behavior. Requests is hidden too — it's a Seerr-specific status list
  // with its own filter pills, not something the Jellyfin library search
  // has any bearing on.
  const hideSearch =
    location.pathname === "/settings" ||
    location.pathname.startsWith("/sonarr") ||
    location.pathname.startsWith("/radarr") ||
    location.pathname.startsWith("/requests") ||
    location.pathname.startsWith("/maintenance");
  const navItems = [
    ...BASE_NAV_ITEMS,
    ...(sonarrEnabled ? [SONARR_NAV_ITEM] : []),
    ...(radarrEnabled ? [RADARR_NAV_ITEM] : []),
    ...(seerrEnabled ? [REQUESTS_NAV_ITEM] : []),
  ];
  const maintenanceEnabled = sonarrEnabled || radarrEnabled || prowlarrEnabled;
  // Keyed on the item set too, so a tab appearing/disappearing (an
  // integration toggled in Settings) re-places the highlight right away.
  const navIndicatorKey = `${location.pathname}|${navItems.length}|${maintenanceEnabled}`;
  useSlidingIndicator(navMainRef, navMainIndicatorRef, '[aria-current="page"]', navIndicatorKey);
  useSlidingIndicator(navBottomRef, navBottomIndicatorRef, '[aria-current="page"]', navIndicatorKey);

  useEffect(() => {
    // Read once at mount (cached in arrConfigStore), then kept current via
    // subscribeArrConfig, so toggling an integration in Settings makes its
    // tab appear/disappear immediately without a full app reload.
    let cancelled = false;
    function apply(config: ArrConfig | null) {
      if (cancelled) return;
      setSonarrEnabled(config?.sonarr?.enabled ?? false);
      setRadarrEnabled(config?.radarr?.enabled ?? false);
      setSeerrEnabled(config?.seerr?.enabled ?? false);
      setProwlarrEnabled(config?.prowlarr?.enabled ?? false);
    }
    getArrConfig().then(apply, () => apply(null));
    const unsubscribe = subscribeArrConfig(apply);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (location.pathname !== "/") setAniListPanel("closed");
  }, [location.pathname, setAniListPanel]);

  useEffect(() => {
    if (location.pathname === "/search") {
      // Only resync from the URL when it didn't come from this component's
      // own navigate() below (which trims for the query string) — otherwise
      // every keystroke's round-trip would strip the space the user just
      // typed back out of the input.
      const params = new URLSearchParams(location.search);
      const urlTerm = params.get("q") ?? "";
      setSearchTerm((current) => (current.trim() === urlTerm ? current : urlTerm));
    } else {
      setSearchTerm("");
      // Not on /search — this is a fresh landing spot to return to once the
      // user starts typing and later clears the box again.
      returnToRef.current = `${location.pathname}${location.search}`;
    }
  }, [location]);

  function handleSearchChange(value: string) {
    setSearchTerm(value);
    const term = value.trim();
    if (term) {
      navigate(`/search?q=${encodeURIComponent(term)}`, { replace: location.pathname === "/search" });
    } else if (location.pathname === "/search") {
      // Cleared back to empty — return to wherever the user was before
      // they started searching, instead of lingering on an empty results page.
      navigate(returnToRef.current ?? "/", { replace: true });
    }
  }

  function handleSearchIconClick() {
    if (searchExpanded && !searchTerm) {
      setSearchOpen(false);
      searchInputRef.current?.blur();
      return;
    }
    setSearchOpen(true);
    searchInputRef.current?.focus();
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
        {/* Each group's active-item highlight is one element that slides
            between its items (see useSlidingIndicator), painted beneath
            them: each item is itself `relative`, so it stacks above this
            earlier positioned sibling. */}
        <div ref={navMainRef} className="relative flex flex-1 flex-col gap-1.5">
          <div ref={navMainIndicatorRef} className="nav-indicator" aria-hidden />
          {navItems.map((item) => {
            const active = item.activeMatch(location.pathname);
            return (
              <Link
                key={item.to}
                to={item.to}
                title={item.label}
                aria-current={active ? "page" : undefined}
                className={`relative flex h-11 w-11 items-center justify-center rounded-[10px] transition-colors ${
                  active ? "text-accent" : "text-text-muted hover:bg-white/5 hover:text-text"
                }`}
              >
                {item.icon}
              </Link>
            );
          })}
        </div>
        <div ref={navBottomRef} className="relative flex flex-col items-center gap-1.5">
          <div ref={navBottomIndicatorRef} className="nav-indicator" aria-hidden />
          {maintenanceEnabled && (
            <Link
              to={MAINTENANCE_NAV_ITEM.to}
              title={MAINTENANCE_NAV_ITEM.label}
              aria-current={MAINTENANCE_NAV_ITEM.activeMatch(location.pathname) ? "page" : undefined}
              className={`relative flex h-11 w-11 items-center justify-center rounded-[10px] transition-colors ${
                MAINTENANCE_NAV_ITEM.activeMatch(location.pathname)
                  ? "text-accent"
                  : "text-text-muted hover:bg-white/5 hover:text-text"
              }`}
            >
              {MAINTENANCE_NAV_ITEM.icon}
            </Link>
          )}
          <Link
            to="/settings"
            title="Settings"
            aria-current={location.pathname === "/settings" ? "page" : undefined}
            className={`relative flex h-11 w-11 items-center justify-center rounded-[10px] transition-colors ${
              location.pathname === "/settings"
                ? "text-accent"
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
      {/* Full-card variant: this wrapper adds an 8px bezel of the frame's
          bg-surface on the right and bottom, and the card below rounds and
          borders all four sides, so the page reads as one inset card. */}
      <div className="flex min-w-0 flex-1 pr-2 pb-2">
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-bg">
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
            <div className="relative min-w-0 flex-1">
              <div
                data-open={searchExpanded}
                className="search-unfurl flex items-center border border-border bg-surface/80 shadow-lg shadow-black/20 backdrop-blur-md"
              >
                {/* preventDefault on mousedown keeps focus in the input, so
                    clicking the icon while open doesn't first blur (and
                    collapse) the bar and then immediately reopen it. */}
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleSearchIconClick}
                  title="Search"
                  aria-label="Search"
                  aria-expanded={searchExpanded}
                  className="flex h-[38px] w-[38px] flex-shrink-0 items-center justify-center text-text-muted transition-colors hover:text-text"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="11" cy="11" r="7" />
                    <path d="M21 21l-4.3-4.3" />
                  </svg>
                </button>
                <input
                  ref={searchInputRef}
                  value={searchTerm}
                  onChange={(e) => handleSearchChange(e.currentTarget.value)}
                  onFocus={() => setSearchOpen(true)}
                  onBlur={() => setSearchOpen(false)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      if (searchTerm) handleSearchChange("");
                      e.currentTarget.blur();
                    }
                  }}
                  tabIndex={searchExpanded ? 0 : -1}
                  aria-hidden={!searchExpanded}
                  placeholder="Search movies, shows…"
                  className="search-unfurl-input min-w-0 flex-1 bg-transparent text-sm text-text placeholder:text-text-muted outline-none"
                />
                {searchTerm && (
                  <button
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSearchChange("")}
                    title="Clear search"
                    aria-label="Clear search"
                    className="mr-3 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full text-text-faint transition-colors hover:text-text"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
        {onHome && (
          <>
            <div className="absolute right-8 top-5 z-10">
              <AniListButton />
            </div>
            <AniListPanels />
          </>
        )}
        {pageLoading && (
          <div
            role="progressbar"
            aria-label="Loading page"
            className="page-loading-bar pointer-events-none absolute inset-x-0 top-0 z-20 h-0.5 overflow-hidden"
          />
        )}
        <OverlayScrollbar
          as="main"
          // Each new page starts at the top instead of inheriting the
          // previous page's scroll offset — except on a back/forward (POP)
          // navigation, which restores the offset that page was scrolled
          // to when the user left it. Keyed on pathname only (not search),
          // so the search bar's per-keystroke ?q= updates don't jump the
          // results back to the top.
          resetScrollKey={location.pathname}
          initialScrollTop={
            navigationType === "POP" ? scrollPositionsRef.current.get(scrollKey) ?? 0 : 0
          }
          onScrollChange={(scrollTop) => {
            scrollPositionsRef.current.set(scrollKey, scrollTop);
          }}
          className={`h-full min-w-0 ${
            // The back button/search row floats at top-5 and is ~44px tall,
            // so a plain pt-6 (24px) leaves its content sitting underneath
            // it. pt-20 (80px) clears it with room to spare. fullBleed
            // screens (Home) place their own content below it manually.
            fullBleed ? "" : "px-8 pb-8 pt-20"
          }`}
        >
          <FullBleedContext.Provider value={setFullBleed}>
            <PageLoadingContext.Provider value={setPageLoading}>
              <Outlet />
            </PageLoadingContext.Provider>
          </FullBleedContext.Provider>
        </OverlayScrollbar>
      </div>
      </div>
    </div>
  );
}
