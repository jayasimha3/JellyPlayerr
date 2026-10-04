import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../lib/AuthContext";
import { InvalidCredentialsError, ServerUnreachableError } from "../lib/jellyfin";
import { listServers, type SavedServer } from "../lib/serverStore";

export default function LoginScreen() {
  const { serverId } = useParams<{ serverId: string }>();
  const navigate = useNavigate();
  const { login } = useAuth();

  const [server, setServer] = useState<SavedServer | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const servers = await listServers();
      const found = servers.find((s) => s.id === serverId) ?? null;
      setServer(found);
      if (!found) {
        setError("That server is no longer saved.");
      }
    })();
  }, [serverId]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!server || !username.trim()) return;

    setSubmitting(true);
    setError(null);
    try {
      await login(server, username, password);
      navigate("/", { replace: true });
    } catch (err) {
      if (err instanceof InvalidCredentialsError) {
        setError(err.message);
      } else if (err instanceof ServerUnreachableError) {
        setError(err.message);
      } else {
        setError("Something went wrong signing in.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="screen">
      <h1>Sign in</h1>
      {server && <p className="server-url">{server.name} — {server.url}</p>}
      <form className="column" onSubmit={handleSubmit}>
        <label htmlFor="username">Username</label>
        <input
          id="username"
          value={username}
          onChange={(e) => setUsername(e.currentTarget.value)}
          disabled={submitting || !server}
          autoFocus
        />
        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.currentTarget.value)}
          disabled={submitting || !server}
        />
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button type="button" onClick={() => navigate("/connect")} disabled={submitting}>
            Back
          </button>
          <button type="submit" className="primary" disabled={submitting || !server}>
            {submitting ? "Signing in…" : "Sign in"}
          </button>
        </div>
      </form>
    </div>
  );
}
