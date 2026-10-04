import { useAuth } from "../lib/AuthContext";

/** Placeholder landing screen. Real library browsing arrives in Phase 2. */
export default function HomeScreen() {
  const { session, logout } = useAuth();

  return (
    <div className="screen">
      <h1>JellyPlayerr</h1>
      {session && (
        <>
          <p>
            Connected to <strong>{session.server.name}</strong> as user {session.userId}.
          </p>
          <button onClick={logout}>Sign out</button>
        </>
      )}
    </div>
  );
}
