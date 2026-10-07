import { createContext } from "react";

/** The setter half of AppShell's fullBleed state — see useFullBleed.ts for why this exists as a context instead of an AppShell prop. */
export const FullBleedContext = createContext<(fullBleed: boolean) => void>(() => {});
