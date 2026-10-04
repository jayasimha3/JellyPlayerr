import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import Button from "../components/ui/Button";
import Screen from "../components/ui/Screen";
import TextField from "../components/ui/TextField";
import { checkServerReachable, normalizeServerUrl, ServerUnreachableError } from "../lib/jellyfin";
import { saveServer } from "../lib/serverStore";

export default function ConnectServerScreen() {
  const navigate = useNavigate();
  const [url, setUrl] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;

    setChecking(true);
    setError(null);
    try {
      const normalized = normalizeServerUrl(url);
      const info = await checkServerReachable(normalized);
      const server = await saveServer(info.serverName, normalized);
      navigate(`/login/${server.id}`);
    } catch (err) {
      if (err instanceof ServerUnreachableError) {
        setError(err.message);
      } else {
        setError("Something went wrong checking that server.");
      }
    } finally {
      setChecking(false);
    }
  }

  return (
    <Screen>
      <h1 className="text-center text-2xl font-semibold">Connect to a server</h1>
      <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
        <TextField
          id="server-url"
          label="Server address"
          placeholder="https://jellyfin.example.com:8096"
          value={url}
          onChange={(e) => setUrl(e.currentTarget.value)}
          disabled={checking}
          autoFocus
        />
        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex justify-center gap-2">
          <Button type="button" onClick={() => navigate(-1)} disabled={checking}>
            Back
          </Button>
          <Button type="submit" variant="primary" disabled={checking}>
            {checking ? "Checking…" : "Connect"}
          </Button>
        </div>
      </form>
    </Screen>
  );
}
