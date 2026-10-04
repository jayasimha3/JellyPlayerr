import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";

const VARIANT_CLASSES: Record<Variant, string> = {
  primary: "bg-accent text-white hover:bg-accent-hover",
  secondary: "bg-surface-raised text-text border border-border hover:border-text-faint",
  ghost: "bg-transparent text-text-muted hover:text-text hover:bg-surface-raised",
  danger: "bg-transparent text-danger border border-danger/40 hover:bg-danger/10",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
}

/** Shared button styling so every screen's actions look consistent. */
export default function Button({ variant = "secondary", className = "", ...props }: ButtonProps) {
  return (
    <button
      className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${className}`}
      {...props}
    />
  );
}
