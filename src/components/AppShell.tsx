import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { useAuth } from "../lib/AuthContext";
import { getUserViews } from "../lib/library";
import Button from "./ui/Button";

/** Persistent top nav (home, library links, search, sign out) wrapping every signed-in screen. */
export default function AppShell({ children }: { children: ReactNode }) {
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  const [views, setViews] = useState<BaseItemDto[]>([]);
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    if (!session) return;
    getUserViews(session.api, session.userId)
      .then(setViews)
      .catch(() => setViews([]));
  }, [session]);

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    const term = searchTerm.trim();
    if (term) navigate(`/search?q=${encodeURIComponent(term)}`);
  }

  async function handleLogout() {
    await logout();
    navigate("/servers", { replace: true });
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-10 flex items-center gap-6 border-b border-border bg-bg/95 px-6 py-3 backdrop-blur">
        <Link to="/" className="text-lg font-semibold text-text">
          JellyPlayerr
        </Link>
        <nav className="flex gap-4 overflow-x-auto">
          {views.map((view) => (
            <Link
              key={view.Id}
              to={`/library/${view.Id}`}
              className="flex-shrink-0 text-sm text-text-muted hover:text-text"
            >
              {view.Name}
            </Link>
          ))}
        </nav>
        <form onSubmit={handleSearchSubmit} className="ml-auto flex items-center gap-2">
          <input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.currentTarget.value)}
            placeholder="Search…"
            className="w-48 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-text outline-none focus:border-accent"
          />
        </form>
        <Link to="/settings" className="text-sm text-text-muted hover:text-text">
          Settings
        </Link>
        <Button variant="ghost" onClick={handleLogout}>
          Sign out
        </Button>
      </header>
      <main className="flex-1 px-6 py-6">{children}</main>
    </div>
  );
}
