import { useRef } from "react";
import { useSlidingIndicator } from "./ui/useSlidingIndicator";

interface ShelfTab<K extends string> {
  key: K;
  label: string;
}

interface ShelfTabsProps<K extends string> {
  tabs: ShelfTab<K>[];
  active: K;
  onChange: (key: K) => void;
  /** Accessible name for the tab list, e.g. "Library". */
  label: string;
}

/**
 * Text tabs that sit beside a Shelf's serif title — active one in full
 * text color with an accent underline (one shared underline that slides
 * between tabs, see useSlidingIndicator), the rest faint. Lets one shelf
 * switch between related feeds (Shows/Movies) instead of stacking a row
 * per feed down the page.
 */
export default function ShelfTabs<K extends string>({ tabs, active, onChange, label }: ShelfTabsProps<K>) {
  const listRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  useSlidingIndicator(listRef, indicatorRef, '[aria-selected="true"]', active);

  return (
    <div ref={listRef} role="tablist" aria-label={label} className="relative flex items-baseline gap-4">
      {tabs.map((tab) => {
        const selected = tab.key === active;
        return (
          <button
            key={tab.key}
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab.key)}
            // The transparent border only reserves the underline's 2px so
            // the row's height and baseline match the indicator drawn over it.
            className={`border-b-2 border-transparent pb-1 text-[13px] font-semibold transition-colors ${
              selected ? "text-text" : "text-text-faint hover:text-text-muted"
            }`}
          >
            {tab.label}
          </button>
        );
      })}
      <span ref={indicatorRef} className="tab-indicator" aria-hidden />
    </div>
  );
}
