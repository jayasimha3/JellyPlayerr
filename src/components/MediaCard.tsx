import { useNavigate } from "react-router-dom";
import type { Api } from "@jellyfin/sdk";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { BaseItemKind } from "@jellyfin/sdk/lib/generated-client/models/base-item-kind";
import { getImageUrl } from "../lib/images";
import { joinMeta } from "../lib/format";

interface MediaCardProps {
  api: Api;
  item: BaseItemDto;
  /** Episodes/resume items read better as a wide thumbnail than a portrait poster. */
  aspect?: "portrait" | "wide";
}

function subtitleFor(item: BaseItemDto): string | undefined {
  if (item.Type === BaseItemKind.Episode) {
    const season = item.ParentIndexNumber;
    const episode = item.IndexNumber;
    if (season != null && episode != null) {
      return joinMeta(item.SeriesName, `S${season}:E${episode}`);
    }
    return item.SeriesName ?? undefined;
  }
  return item.ProductionYear ? String(item.ProductionYear) : undefined;
}

/** A poster/thumbnail card used in shelves and library grids, with a resume bar if partially watched. */
export default function MediaCard({ api, item, aspect = "portrait" }: MediaCardProps) {
  const navigate = useNavigate();
  const wide = aspect === "wide" || item.Type === BaseItemKind.Episode;
  const imageUrl = getImageUrl(api, item, { maxWidth: wide ? 440 : 300 });
  const played = item.UserData?.Played;
  const progress = item.UserData?.PlayedPercentage;

  return (
    <button
      onClick={() => navigate(`/item/${item.Id}`)}
      className="group flex w-36 flex-shrink-0 flex-col gap-2 text-left sm:w-40"
      style={wide ? { width: "15rem" } : undefined}
    >
      <div
        className={`relative overflow-hidden rounded-lg bg-surface-raised ring-1 ring-border transition-transform duration-150 group-hover:scale-[1.03] group-hover:ring-accent ${
          wide ? "aspect-video" : "aspect-[2/3]"
        }`}
      >
        {imageUrl ? (
          <img src={imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center p-2 text-center text-xs text-text-faint">
            {item.Name}
          </div>
        )}
        {played && (
          <span className="absolute right-1.5 top-1.5 rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-white">
            ✓
          </span>
        )}
        {typeof progress === "number" && progress > 0 && progress < 100 && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-black/50">
            <div className="h-full bg-accent" style={{ width: `${progress}%` }} />
          </div>
        )}
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-text">{item.Name}</p>
        {subtitleFor(item) && (
          <p className="truncate text-xs text-text-muted">{subtitleFor(item)}</p>
        )}
      </div>
    </button>
  );
}
