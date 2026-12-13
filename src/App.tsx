import { lazy, Suspense, useEffect } from "react";
import { Navigate, Route, HashRouter, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/AuthContext";
import { WatchlistProvider } from "./lib/WatchlistContext";
import { AniListProvider } from "./lib/AniListContext";
import { getSettings, applyAccentColor } from "./lib/settingsStore";
import { hideSplash } from "./lib/splash";
import TitleBar from "./components/TitleBar";
import AppShell from "./components/AppShell";
import ErrorBoundary from "./components/ErrorBoundary";
import ServerGate from "./screens/ServerGate";
import LoginScreen from "./screens/LoginScreen";
import HomeScreen from "./screens/HomeScreen";
import LibrariesScreen from "./screens/LibrariesScreen";
import LibraryScreen from "./screens/LibraryScreen";
import ItemDetailScreen from "./screens/ItemDetailScreen";
import SearchScreen from "./screens/SearchScreen";
import PlayerScreen from "./screens/PlayerScreen";
import SettingsScreen from "./screens/SettingsScreen";
import SubtitlePreviewScreen from "./screens/SubtitlePreviewScreen";
import SonarrScreen from "./screens/SonarrScreen";
import SonarrSeriesDetailScreen from "./screens/SonarrSeriesDetailScreen";
import SonarrActivityScreen from "./screens/SonarrActivityScreen";
import RadarrScreen from "./screens/RadarrScreen";
import RadarrMovieDetailScreen from "./screens/RadarrMovieDetailScreen";
import RadarrActivityScreen from "./screens/RadarrActivityScreen";
import RequestsScreen from "./screens/RequestsScreen";
import MaintenanceScreen from "./screens/MaintenanceScreen";
import "./App.css";

// Dev-only: import.meta.env.DEV is statically false in production builds, so
// the dynamic import is dead code there and the screen never ships.
const MpvSpikeScreen = import.meta.env.DEV ? lazy(() => import("./screens/MpvSpikeScreen")) : null;

/**
 * Auth gate plus the persistent app chrome, combined into one layout route
 * (see AppShell's own doc comment for why AppShell has to be mounted once
 * here rather than instantiated by each screen) — every screen below
 * renders through this via <Outlet/>, so it only needs to worry about its
 * own content, not auth or chrome.
 */
function RequireSession() {
  const { session, restoring } = useAuth();
  if (restoring) return <div className="screen">Loading…</div>;
  if (!session) return <Navigate to="/servers" replace />;
  return <AppShell />;
}

/**
 * Releases the launch splash as soon as the app lands anywhere but Home
 * (e.g. a failed session restore redirecting to /servers). Home releases
 * it itself once all its sections have loaded.
 */
function SplashRelease() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (pathname !== "/") hideSplash();
  }, [pathname]);
  return null;
}

function AppRoutes() {
  return (
    <Routes>
      {/* Standing diagnostic route from the Phase 3 libmpv embedding spike —
          no auth gate, not part of normal navigation, but kept (rather than
          deleted) as a quick way to re-verify the plugin/DLL setup directly
          against an arbitrary URL if PlayerScreen ever misbehaves. Dev
          builds only. */}
      {MpvSpikeScreen && (
        <Route
          path="/mpv-spike"
          element={
            <Suspense fallback={null}>
              <MpvSpikeScreen />
            </Suspense>
          }
        />
      )}
      <Route path="/servers" element={<ServerGate />} />
      {/* Connecting a server is now the login screen's own first step. */}
      <Route path="/connect" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<LoginScreen />} />
      <Route path="/login/:serverId" element={<LoginScreen />} />
      {/* PlayerScreen has no AppShell chrome (see its own doc comment) so
          it stays outside the AppShell layout route, with its own
          identical auth gate. */}
      <Route
        path="/play/:itemId"
        element={
          <RequireSessionNoShell>
            <PlayerScreen />
          </RequireSessionNoShell>
        }
      />
      {/* Same no-chrome setup as /play (mpv fills the stage), but no auth
          gate — it never touches the server. Opened from Settings. */}
      <Route path="/subtitle-preview" element={<SubtitlePreviewScreen />} />
      <Route element={<RequireSession />}>
        <Route path="/" element={<HomeScreen />} />
        <Route path="/libraries" element={<LibrariesScreen />} />
        <Route path="/library/:libraryId" element={<LibraryScreen />} />
        <Route path="/item/:itemId" element={<ItemDetailScreen />} />
        <Route path="/search" element={<SearchScreen />} />
        {/* Seerr/TMDB titles not (yet) in the library — same ItemDetailScreen component as /item, see its own doc comment */}
        <Route path="/seerr/:mediaType/:tmdbId" element={<ItemDetailScreen />} />
        <Route path="/settings" element={<SettingsScreen />} />
        <Route path="/sonarr" element={<SonarrScreen />} />
        <Route path="/sonarr/activity" element={<SonarrActivityScreen />} />
        <Route path="/sonarr/series/:seriesId" element={<SonarrSeriesDetailScreen />} />
        <Route path="/radarr" element={<RadarrScreen />} />
        <Route path="/radarr/activity" element={<RadarrActivityScreen />} />
        <Route path="/radarr/movie/:movieId" element={<RadarrMovieDetailScreen />} />
        <Route path="/requests" element={<RequestsScreen />} />
        <Route path="/maintenance" element={<MaintenanceScreen />} />
      </Route>
    </Routes>
  );
}

/** Same auth gate as RequireSession, minus AppShell — see the /play route's own comment above. */
function RequireSessionNoShell({ children }: { children: React.ReactNode }) {
  const { session, restoring } = useAuth();
  if (restoring) return <div className="screen">Loading…</div>;
  if (!session) return <Navigate to="/servers" replace />;
  return <>{children}</>;
}

function App() {
  // Local app preference, not account-bound — applied before/independent of
  // auth so the accent is correct on the pre-login server/connect screens too.
  useEffect(() => {
    getSettings()
      .then((settings) => applyAccentColor(settings.accent_color))
      .catch(() => {});
  }, []);

  return (
    <AuthProvider>
      <WatchlistProvider>
        <AniListProvider>
          <HashRouter>
            <SplashRelease />
            <TitleBar />
            {/* Pushes every screen down below the fixed titlebar. PlayerScreen
                positions its own fixed stage instead (below the titlebar while
                windowed, full-window in fullscreen — see PlayerScreen.css). */}
            <div className="app-content">
              <ErrorBoundary>
                <AppRoutes />
              </ErrorBoundary>
            </div>
          </HashRouter>
        </AniListProvider>
      </WatchlistProvider>
    </AuthProvider>
  );
}

export default App;
