import type { InputHTMLAttributes } from "react";

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
}

/** Labeled text input matching the app's dark input styling. */
export default function TextField({ label, id, className = "", ...props }: TextFieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-text-muted">
        {label}
      </label>
      <input
        id={id}
        className={`rounded-lg border border-border bg-surface px-3 py-2 text-text outline-none transition-colors placeholder:text-text-faint focus:border-accent disabled:opacity-50 ${className}`}
        {...props}
      />
    </div>
  );
}
