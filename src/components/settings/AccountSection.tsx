import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/AuthContext";
import { getUserInfo, type UserInfo } from "../../lib/jellyfinUserPrefs";
import Button from "../ui/Button";
import { SectionHeader } from "./shared";

/** Formats an ISO date string the way the official web client's account page does. */
function formatDate(iso: string | null): string | undefined {
  if (!iso) return undefined;
  return new Date(iso).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** One label/value pair in the account facts grid. */
function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="mb-1 text-xs font-semibold uppercase tracking-[0.1em] text-text-faint">{label}</p>
      <p className="text-[15px] font-medium text-text">{value}</p>
    </div>
  );
}

export default function AccountSection() {
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  const [userInfo, setUserInfo] = useState<UserInfo | null>(null);
  const [userInfoLoading, setUserInfoLoading] = useState(true);

  useEffect(() => {
    if (!session) return;
    getUserInfo(session.api, session.userId)
      .then(setUserInfo)
      .catch(() => setUserInfo(null))
      .finally(() => setUserInfoLoading(false));
  }, [session]);

  async function handleSwitchServer() {
    await logout();
    navigate("/servers", { replace: true });
  }

  const facts: Array<[string, string]> = [];
  if (userInfo?.name) facts.push(["Username", userInfo.name]);
  if (session) facts.push(["Server", session.server.name]);
  if (userInfo) facts.push(["Role", userInfo.isAdministrator ? "Administrator" : "Standard user"]);
  const lastLogin = formatDate(userInfo?.lastLoginDate ?? null);
  if (lastLogin) facts.push(["Last sign-in", lastLogin]);

  return (
    <div className="flex flex-col gap-10">
      <SectionHeader title="Account" />
      <section className="flex flex-col gap-5 rounded-xl border border-border bg-surface p-5">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-full bg-accent/15 text-xl font-semibold text-accent">
            {userInfo?.name?.[0]?.toUpperCase() ?? "?"}
          </div>
          <div className="min-w-0">
            <p className="truncate font-serif text-lg font-medium text-text">
              {userInfoLoading ? "Loading…" : userInfo?.name ?? "Unknown user"}
            </p>
            {session && (
              <p className="truncate text-sm text-text-muted">
                {session.server.name} · {session.server.url}
              </p>
            )}
          </div>
        </div>

        {!userInfoLoading && facts.length > 0 && (
          <div className="grid grid-cols-2 gap-4 border-t border-border pt-5 sm:grid-cols-4">
            {facts.map(([label, value]) => (
              <Fact key={label} label={label} value={value} />
            ))}
          </div>
        )}

        <div className="border-t border-border pt-5">
          <Button variant="secondary" onClick={handleSwitchServer}>
            Sign out / switch server
          </Button>
        </div>
      </section>
    </div>
  );
}
