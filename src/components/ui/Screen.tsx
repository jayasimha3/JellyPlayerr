import type { ReactNode } from "react";

/** Centered narrow-column shell used by the auth/onboarding screens. */
export default function Screen({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex h-full max-w-md flex-col gap-6 px-6 py-[10vh]">
      {children}
    </div>
  );
}
