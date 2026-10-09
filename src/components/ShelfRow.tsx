import type { ReactNode } from "react";
import type { Api } from "@jellyfin/sdk";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import MediaCard from "./MediaCard";

interface ShelfProps {
  title: string;
  /** Sits right after the title — e.g. a ShelfTabs switcher. */
  tabs?: ReactNode;
  /** Pushed to the far right of the header — e.g. a "See all" link or source label. */
  trailing?: ReactNode;
  children: ReactNode;
}

/**
 * The titled, horizontally-scrolling row layout shared by every shelf.
 * Takes its cards as children so non-Jellyfin cards (Seerr results) can
 * reuse the exact same header and scroll treatment as ShelfRow.
 */
export function Shelf({ title, tabs, trailing, children }: ShelfProps) {
  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div className="flex items-baseline gap-5">
        <h2 className="font-serif text-xl font-medium tracking-tight text-text">{title}</h2>
        {tabs}
        {trailing && <div className="ml-auto flex items-baseline">{trailing}</div>}
      </div>
      {/* min-w-0 keeps this row's own scrollbar from forcing the whole page
          wide. overflow-x-auto clips BOTH axes (the CSS spec computes an
          "auto" value for the other axis whenever one axis is non-visible),
          so padding on every side is needed to leave room for each card's
          hover-scale growth. Horizontal padding matters most for the first
          and last cards: a middle card's growth is absorbed by the gap to
          its neighbors, but the first/last card's outer edge butts
          straight against this container's own edge with no such slack.
          The matching -mx/-my negative margins cancel the padding's effect
          on layout spacing between this row and its siblings. */}
      <div className="-mx-4 -my-4 flex min-w-0 gap-4 overflow-x-auto px-4 py-4">{children}</div>
    </section>
  );
}

interface ShelfRowProps {
  title: string;
  api: Api;
  items: BaseItemDto[];
  aspect?: "portrait" | "wide";
  tabs?: ReactNode;
  trailing?: ReactNode;
}

/** A Shelf of Jellyfin media cards. Renders nothing if empty. */
export default function ShelfRow({ title, api, items, aspect, tabs, trailing }: ShelfRowProps) {
  if (items.length === 0) return null;

  return (
    <Shelf title={title} tabs={tabs} trailing={trailing}>
      {items.map((item) => (
        <MediaCard key={item.Id} api={api} item={item} aspect={aspect} />
      ))}
    </Shelf>
  );
}
