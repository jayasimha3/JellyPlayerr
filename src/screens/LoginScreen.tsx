import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import Button from "../components/ui/Button";
import Screen from "../components/ui/Screen";
import TextField from "../components/ui/TextField";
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
    <Screen>
      <h1 className="text-center text-2xl font-semibold">Sign in</h1>
      {server && (
        <p className="text-center text-sm text-text-muted">
          {server.name} — {server.url}
        </p>
      )}
      <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
        <TextField
          id="username"
          label="Username"
          value={username}
          onChange={(e) => setUsername(e.currentTarget.value)}
          disabled={submitting || !server}
          autoFocus
        />
        <TextField
          id="password"
          label="Password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.currentTarget.value)}
          disabled={submitting || !server}
        />
        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex justify-center gap-2">
          <Button type="button" onClick={() => navigate("/connect")} disabled={submitting}>
            Back
          </Button>
          <Button type="submit" variant="primary" disabled={submitting || !server}>
            {submitting ? "Signing in…" : "Sign in"}
          </Button>
        </div>
      </form>
    </Screen>
  );
}
