import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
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
    <div className="screen">
      <h1>Servers</h1>
      {error && <p className="error">{error}</p>}
      {loading ? (
        <p>Loading…</p>
      ) : servers.length === 0 ? (
        <p>No servers added yet.</p>
      ) : (
        <ul className="server-list">
          {servers.map((server) => (
            <li key={server.id} className="server-list-item">
              {editingId === server.id ? (
                <form
                  className="row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleRenameSubmit(server.id);
                  }}
                >
                  <input
                    autoFocus
                    value={editingName}
                    onChange={(e) => setEditingName(e.currentTarget.value)}
                  />
                  <button type="submit">Save</button>
                  <button type="button" onClick={() => setEditingId(null)}>
                    Cancel
                  </button>
                </form>
              ) : (
                <>
                  <button
                    className="server-connect-button"
                    onClick={() => navigate(`/login/${server.id}`)}
                  >
                    <strong>{server.name}</strong>
                    <span className="server-url">{server.url}</span>
                  </button>
                  <div className="server-actions">
                    <button
                      onClick={() => {
                        setEditingId(server.id);
                        setEditingName(server.name);
                      }}
                    >
                      Edit
                    </button>
                    <button onClick={() => handleDelete(server)}>Delete</button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <button className="primary" onClick={() => navigate("/connect")}>
        Add server
      </button>
    </div>
  );
}
