import AniListSection from "./AniListSection";
import { SectionHeader } from "./shared";

/**
 * Account-based integrations (services you log in to), kept apart from
 * Server connections, which is for self-hosted services you point at a URL.
 */
export default function IntegrationsSection() {
  return (
    <div className="flex flex-col gap-8">
      <SectionHeader title="Integrations" />
      <AniListSection />
    </div>
  );
}
