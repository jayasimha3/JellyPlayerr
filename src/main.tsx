import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";
import { armSplashTimeout } from "./lib/splash";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// The window starts hidden (tauri.conf.json: visible: false) so the native
// surface never paints before content does. Two rAFs guarantee the browser
// has actually painted React's first frame — not just that render() returned
// — before we show the window. The static splash from index.html stays up
// until the first screen is ready (see lib/splash.ts and SplashRelease).
requestAnimationFrame(() => {
  requestAnimationFrame(() => {
    getCurrentWindow()
      .show()
      .catch(() => {});
    armSplashTimeout();
  });
});
