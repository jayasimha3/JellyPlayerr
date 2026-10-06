import { useNavigate } from "react-router-dom";
import Button from "../ui/Button";
import SonarrIcon from "./SonarrIcon";

/** Shared empty state for every Sonarr screen when the integration isn't configured+enabled yet. */
export default function SonarrNotConfigured() {
  const navigate = useNavigate();
  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border border-border bg-surface px-8 py-14 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-accent/15 text-accent">
        <SonarrIcon size={26} />
      </div>
      <div>
        <p className="font-serif text-lg font-medium text-text">Sonarr isn't connected</p>
        <p className="mt-1 max-w-sm text-sm text-text-muted">
          Add your Sonarr URL and API key in Settings to manage show monitoring and searches from here.
        </p>
      </div>
      <Button variant="primary" onClick={() => navigate("/settings?section=connections")}>
        Open Sonarr settings
      </Button>
    </div>
  );
}
