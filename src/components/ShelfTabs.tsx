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
 * text color with an accent underline, the rest faint. Lets one shelf
 * switch between related feeds (Shows/Movies) instead of stacking a row
 * per feed down the page.
 */
export default function ShelfTabs<K extends string>({ tabs, active, onChange, label }: ShelfTabsProps<K>) {
  return (
    <div role="tablist" aria-label={label} className="flex items-baseline gap-4">
      {tabs.map((tab) => {
        const selected = tab.key === active;
        return (
          <button
            key={tab.key}
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab.key)}
            className={`border-b-2 pb-1 text-[13px] font-semibold transition-colors ${
              selected ? "border-accent text-text" : "border-transparent text-text-faint hover:text-text-muted"
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
