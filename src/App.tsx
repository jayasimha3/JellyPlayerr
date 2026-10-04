import { Navigate, Route, HashRouter, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/AuthContext";
import ServerListScreen from "./screens/ServerListScreen";
import ConnectServerScreen from "./screens/ConnectServerScreen";
import LoginScreen from "./screens/LoginScreen";
import HomeScreen from "./screens/HomeScreen";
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
