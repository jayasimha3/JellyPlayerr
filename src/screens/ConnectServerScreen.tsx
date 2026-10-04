import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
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
    <div className="screen">
      <h1>Connect to a server</h1>
      <form className="column" onSubmit={handleSubmit}>
        <label htmlFor="server-url">Server address</label>
        <input
          id="server-url"
          placeholder="https://jellyfin.example.com:8096"
          value={url}
          onChange={(e) => setUrl(e.currentTarget.value)}
          disabled={checking}
          autoFocus
        />
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button type="button" onClick={() => navigate(-1)} disabled={checking}>
            Back
          </button>
          <button type="submit" className="primary" disabled={checking}>
            {checking ? "Checking…" : "Connect"}
          </button>
        </div>
      </form>
    </div>
  );
}
