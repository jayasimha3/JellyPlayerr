import type { ReactNode } from "react";

/** Subsection title — the app's own back button (AppShell) handles returning to the menu. */
export function SectionHeader({ title }: { title: string }) {
  return <h1 className="font-serif text-2xl font-medium tracking-tight text-text">{title}</h1>;
}

/**
 * Small "(i)" trigger that reveals a popover of explanatory text on hover
 * or keyboard focus. Used next to controls whose options are named after
 * the underlying technical values (e.g. mpv property values) rather than
 * plain-language labels, so the meaning still needs to live somewhere.
 */
export function InfoTooltip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        aria-label={label}
        className="flex h-4 w-4 items-center justify-center rounded-full border border-text-faint/50 text-[10px] leading-none text-text-faint transition-colors hover:border-accent hover:text-accent focus-visible:border-accent focus-visible:text-accent"
      >
        i
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 w-72 -translate-x-1/2 rounded-lg border border-border bg-surface-raised p-3 text-xs leading-relaxed text-text-muted opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {children}
      </span>
    </span>
  );
}

export const selectClass =
  "rounded-lg border border-border bg-surface px-3 py-2 text-text outline-none transition-colors focus:border-accent";
