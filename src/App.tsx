import { Navigate, Route, HashRouter, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/AuthContext";
import ServerListScreen from "./screens/ServerListScreen";
import ConnectServerScreen from "./screens/ConnectServerScreen";
import LoginScreen from "./screens/LoginScreen";
import HomeScreen from "./screens/HomeScreen";
import LibraryScreen from "./screens/LibraryScreen";
import ItemDetailScreen from "./screens/ItemDetailScreen";
import SearchScreen from "./screens/SearchScreen";
import PlayerScreen from "./screens/PlayerScreen";
import SettingsScreen from "./screens/SettingsScreen";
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
    </Routes>
  );
}

function App() {
  return (
    <AuthProvider>
      <HashRouter>
        <AppRoutes />
      </HashRouter>
    </AuthProvider>
  );
}

export default App;
