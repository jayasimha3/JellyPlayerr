import type { Api } from "@jellyfin/sdk";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import MediaCard from "./MediaCard";

interface ShelfRowProps {
  title: string;
  api: Api;
  items: BaseItemDto[];
  aspect?: "portrait" | "wide";
}

/** A titled, horizontally-scrolling row of media cards (a "shelf"). Renders nothing if empty. */
export default function ShelfRow({ title, api, items, aspect }: ShelfRowProps) {
  if (items.length === 0) return null;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-text">{title}</h2>
      <div className="flex gap-4 overflow-x-auto pb-2">
        {items.map((item) => (
          <MediaCard key={item.Id} api={api} item={item} aspect={aspect} />
        ))}
      </div>
    </section>
  );
}
