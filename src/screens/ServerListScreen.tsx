import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Button from "../components/ui/Button";
import Screen from "../components/ui/Screen";
import { deleteServer, listServers, renameServer, type SavedServer } from "../lib/serverStore";

export default function ServerListScreen() {
  const navigate = useNavigate();
  const [servers, setServers] = useState<SavedServer[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    setLoading(true);
    try {
      setServers(await listServers());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function handleDelete(server: SavedServer) {
    if (!confirm(`Remove "${server.name}"? This also deletes its saved login.`)) return;
    await deleteServer(server.id);
    await refresh();
  }

  async function handleRenameSubmit(id: string) {
    const name = editingName.trim();
    if (name) {
      await renameServer(id, name);
      await refresh();
    }
    setEditingId(null);
  }

  return (
    <Screen>
      <h1 className="text-center text-2xl font-semibold">Servers</h1>
      {error && <p className="text-sm text-danger">{error}</p>}
      {loading ? (
        <p className="text-center text-text-muted">Loading…</p>
      ) : servers.length === 0 ? (
        <p className="text-center text-text-muted">No servers added yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {servers.map((server) => (
            <li
              key={server.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-border p-3"
            >
              {editingId === server.id ? (
                <form
                  className="flex flex-1 gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleRenameSubmit(server.id);
                  }}
                >
                  <input
                    autoFocus
                    value={editingName}
                    onChange={(e) => setEditingName(e.currentTarget.value)}
                    className="flex-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-text outline-none focus:border-accent"
                  />
                  <Button type="submit" variant="primary">
                    Save
                  </Button>
                  <Button type="button" onClick={() => setEditingId(null)}>
                    Cancel
                  </Button>
                </form>
              ) : (
                <>
                  <button
                    className="flex flex-1 flex-col items-start gap-0.5 text-left"
                    onClick={() => navigate(`/login/${server.id}`)}
                  >
                    <strong className="font-medium">{server.name}</strong>
                    <span className="text-xs text-text-muted">{server.url}</span>
                  </button>
                  <div className="flex gap-2">
                    <Button
                      onClick={() => {
                        setEditingId(server.id);
                        setEditingName(server.name);
                      }}
                    >
                      Edit
                    </Button>
                    <Button variant="danger" onClick={() => handleDelete(server)}>
                      Delete
                    </Button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <Button variant="primary" onClick={() => navigate("/connect")}>
        Add server
      </Button>
    </Screen>
  );
}
