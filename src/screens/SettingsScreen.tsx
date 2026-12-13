import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getVersion } from "@tauri-apps/api/app";
import PlaybackSection from "../components/settings/PlaybackSection";
import SubtitleAppearanceSection from "../components/settings/SubtitleAppearanceSection";
import ClientSettingsSection from "../components/settings/ClientSettingsSection";
import ServerConnectionsSection from "../components/settings/ServerConnectionsSection";
import AccountSection from "../components/settings/AccountSection";
import IntegrationsSection from "../components/settings/IntegrationsSection";
import UpdateChecker from "../components/settings/UpdateChecker";

/**
 * Covers two distinct kinds of settings, kept clearly separated in the UI:
 * - This app's own local, client-only prefs (subtitle rendering/appearance
 *   — no Jellyfin server equivalent), via lib/settingsStore.ts.
 * - The signed-in user's actual Jellyfin account preferences
 *   (UserConfiguration — audio/subtitle language, subtitle mode, remember
 *   selections, autoplay next episode), via lib/jellyfinUserPrefs.ts. These
 *   live on the server and are shared with every other Jellyfin client the
 *   user signs into — same object the official web client's Playback/
 *   Display preference pages edit.
 *
 * Laid out as a menu of subsections (matching the Home/Library "Editorial
 * Cinema" identity — serif headings, pill actions, warm dark surfaces)
 * rather than one long scrolling form, with the global search bar hidden
 * for this route (see AppShell) since it has no role here. The app's
 * regular back button (also from AppShell) backs out of a subsection to
 * the menu, then out of Settings entirely — no second, Settings-only back
 * control. About has no settings of its own, so it's a static footer on
 * the menu rather than a subsection.
 */

type SectionId = "playback" | "subtitles" | "client" | "connections" | "integrations" | "account";

interface SectionDef {
  id: SectionId;
  title: string;
  description: string;
  icon: ReactNode;
}

const SECTIONS: SectionDef[] = [
  {
    id: "playback",
    title: "Playback",
    description: "Audio, subtitle language, and autoplay — synced to your Jellyfin account.",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M3 2.5v11l10-5.5-10-5.5z" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
  {
    id: "subtitles",
    title: "Subtitle appearance",
    description: "Font, size, color, and styled (ASS/SSA) subtitle overrides.",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="M6 14h4M12 14h6M6 10h12" strokeWidth="1.6" />
      </svg>
    ),
  },
  {
    id: "client",
    title: "Client settings",
    description: "Accent color, Home screen rows, local playback fallbacks, and watchlist management — all local to this install.",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 3.5v17M3.5 12h17" strokeWidth="1.4" opacity="0.5" />
      </svg>
    ),
  },
  {
    id: "connections",
    title: "Server connections",
    description: "Connect Sonarr, Radarr, Seerr, and Prowlarr to manage monitoring, searches, requests, and indexers from JellyPlayerr.",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="3" y="4" width="18" height="7" rx="1.5" />
        <rect x="3" y="13" width="18" height="7" rx="1.5" />
        <path d="M7 7.5h.01M7 16.5h.01" strokeWidth="2.2" />
      </svg>
    ),
  },
  {
    id: "integrations",
    title: "Integrations",
    description: "Log in to services like AniList to track what you watch.",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
        <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
      </svg>
    ),
  },
  {
    id: "account",
    title: "Account",
    description: "Server connection and sign-out.",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="8" r="3.5" />
        <path d="M4.5 20c1.4-3.6 4.4-5.5 7.5-5.5s6.1 1.9 7.5 5.5" />
      </svg>
    ),
  },
];

/** Section menu card — same editorial card language as the Library view's view cards. */
function SectionCard({ section, onOpen }: { section: SectionDef; onOpen: () => void }) {
  return (
    <button
      onClick={onOpen}
      className="group flex items-center gap-4 rounded-xl border border-border bg-surface px-5 py-4 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-accent/60 hover:bg-surface-raised"
    >
      <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
        {section.icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-serif text-lg font-medium tracking-tight text-text">{section.title}</p>
        <p className="truncate text-sm text-text-muted">{section.description}</p>
      </div>
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        className="flex-shrink-0 text-text-faint transition-colors group-hover:text-accent"
      >
        <path d="M9 18l6-6-6-6" />
      </svg>
    </button>
  );
}

/** Static footer on the menu screen — About has no settings of its own, so no subsection either. */
function AboutFooter() {
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    getVersion()
      .then(setVersion)
      .catch(() => setVersion(null));
  }, []);

  return (
    <div className="mt-auto flex flex-col items-center gap-0.5 pt-10 text-center">
      <UpdateChecker label={`JellyPlayerr${version ? ` v${version}` : ""}`} />
      <p className="text-xs text-text-faint">A dedicated Jellyfin client with arr stack integration.</p>
    </div>
  );
}

export default function SettingsScreen() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // The active subsection lives in the URL (not just component state) so
  // the app's regular back button — plain browser-history navigate(-1), via
  // AppShell — steps subsection → menu → wherever Settings was opened from,
  // the same as it does on every other screen, with no separate in-page
  // back control needed here.
  const active = searchParams.get("section") as SectionId | null;

  return (
    <div className="mx-auto flex min-h-full max-w-2xl flex-col gap-8 pb-10 pt-10">
      {active === null ? (
        <>
          <h1 className="font-serif text-2xl font-medium tracking-tight text-text">Settings</h1>
          <div className="flex flex-col gap-3">
            {SECTIONS.map((section) => (
              <SectionCard
                key={section.id}
                section={section}
                onOpen={() => navigate(`/settings?section=${section.id}`)}
              />
            ))}
          </div>
          <AboutFooter />
        </>
      ) : active === "playback" ? (
        <PlaybackSection />
      ) : active === "subtitles" ? (
        <SubtitleAppearanceSection />
      ) : active === "client" ? (
        <ClientSettingsSection />
      ) : active === "connections" ? (
        <ServerConnectionsSection />
      ) : active === "integrations" ? (
        <IntegrationsSection />
      ) : (
        <AccountSection />
      )}
    </div>
  );
}
