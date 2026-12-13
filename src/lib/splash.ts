/**
 * The static launch splash from index.html. It stays up through the first
 * load of Home (every section's data, not just the first paint) so the app
 * opens on a finished page instead of sections popping in one by one.
 * Any other first screen (login, server picker) releases it immediately.
 */

/** Longest the splash will wait on Home — a slow Sonarr/Seerr shouldn't hold the whole app back. */
const SPLASH_MAX_MS = 10_000;

let released = false;

/** Fades out and removes the splash. Idempotent — only the first call does anything. */
export function hideSplash(): void {
  if (released) return;
  released = true;
  const splash = document.getElementById("splash");
  if (!splash) return;
  splash.addEventListener("transitionend", () => splash.remove(), { once: true });
  splash.classList.add("splash-hidden");
}

/** Starts the safety cap — called once the window is shown. */
export function armSplashTimeout(): void {
  setTimeout(hideSplash, SPLASH_MAX_MS);
}
