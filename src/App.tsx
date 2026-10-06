import { Navigate, Route, HashRouter, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/AuthContext";
import TitleBar from "./components/TitleBar";
import ServerListScreen from "./screens/ServerListScreen";
import ConnectServerScreen from "./screens/ConnectServerScreen";
import LoginScreen from "./screens/LoginScreen";
import HomeScreen from "./screens/HomeScreen";
import LibrariesScreen from "./screens/LibrariesScreen";
import LibraryScreen from "./screens/LibraryScreen";
import ItemDetailScreen from "./screens/ItemDetailScreen";
import SearchScreen from "./screens/SearchScreen";
import PlayerScreen from "./screens/PlayerScreen";
import SettingsScreen from "./screens/SettingsScreen";
import SonarrScreen from "./screens/SonarrScreen";
import SonarrSeriesDetailScreen from "./screens/SonarrSeriesDetailScreen";
import SonarrActivityScreen from "./screens/SonarrActivityScreen";
import RadarrScreen from "./screens/RadarrScreen";
import RadarrMovieDetailScreen from "./screens/RadarrMovieDetailScreen";
import RadarrActivityScreen from "./screens/RadarrActivityScreen";
import MpvSpikeScreen from "./screens/MpvSpikeScreen";
import "./App.css";

function RequireSession({ children }: { children: React.ReactNode }) {
  const { session, restoring } = useAuth();
  if (restoring) return <div className="screen">Loading…</div>;
  if (!session) return <Navigate to="/servers" replace />;
  return <>{children}</>;
}

function AppRoutes() {
  return (
    <Routes>
      {/* Standing diagnostic route from the Phase 3 libmpv embedding spike —
          no auth gate, not part of normal navigation, but kept (rather than
          deleted) as a quick way to re-verify the plugin/DLL setup directly
          against an arbitrary URL if PlayerScreen ever misbehaves. */}
      <Route path="/mpv-spike" element={<MpvSpikeScreen />} />
      <Route path="/servers" element={<ServerListScreen />} />
      <Route path="/connect" element={<ConnectServerScreen />} />
      <Route path="/login/:serverId" element={<LoginScreen />} />
      <Route
        path="/"
        element={
          <RequireSession>
            <HomeScreen />
          </RequireSession>
        }
      />
      <Route
        path="/libraries"
        element={
          <RequireSession>
            <LibrariesScreen />
          </RequireSession>
        }
      />
      <Route
        path="/library/:libraryId"
        element={
          <RequireSession>
            <LibraryScreen />
          </RequireSession>
        }
      />
      <Route
        path="/item/:itemId"
        element={
          <RequireSession>
            <ItemDetailScreen />
          </RequireSession>
        }
      />
      <Route
        path="/search"
        element={
          <RequireSession>
            <SearchScreen />
          </RequireSession>
        }
      />
      <Route
        path="/play/:itemId"
        element={
          <RequireSession>
            <PlayerScreen />
          </RequireSession>
        }
      />
      <Route
        path="/settings"
        element={
          <RequireSession>
            <SettingsScreen />
          </RequireSession>
        }
      />
      <Route
        path="/sonarr"
        element={
          <RequireSession>
            <SonarrScreen />
          </RequireSession>
        }
      />
      <Route
        path="/sonarr/activity"
        element={
          <RequireSession>
            <SonarrActivityScreen />
          </RequireSession>
        }
      />
      <Route
        path="/sonarr/series/:seriesId"
        element={
          <RequireSession>
            <SonarrSeriesDetailScreen />
          </RequireSession>
        }
      />
      <Route
        path="/radarr"
        element={
          <RequireSession>
            <RadarrScreen />
          </RequireSession>
        }
      />
      <Route
        path="/radarr/activity"
        element={
          <RequireSession>
            <RadarrActivityScreen />
          </RequireSession>
        }
      />
      <Route
        path="/radarr/movie/:movieId"
        element={
          <RequireSession>
            <RadarrMovieDetailScreen />
          </RequireSession>
        }
      />
    </Routes>
  );
}

function App() {
  return (
    <AuthProvider>
      <HashRouter>
        <TitleBar />
        {/* Pushes every screen down below the fixed titlebar. PlayerScreen
            itself is unaffected: it's `position: fixed; inset: 0`, not part
            of normal flow, and the titlebar is hidden outright while it's
            mounted (body.player-active, see App.css). */}
        <div className="app-content">
          <AppRoutes />
        </div>
      </HashRouter>
    </AuthProvider>
  );
}

export default App;
