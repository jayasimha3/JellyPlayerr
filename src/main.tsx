import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// The window starts hidden (tauri.conf.json: visible: false) so the native
// surface never paints before content does. Two rAFs guarantee the browser
// has actually painted React's first frame — not just that render() returned
// — before we show the window and fade the static splash from index.html.
requestAnimationFrame(() => {
  requestAnimationFrame(() => {
    getCurrentWindow()
      .show()
      .catch(() => {});
    const splash = document.getElementById("splash");
    if (splash) {
      splash.addEventListener("transitionend", () => splash.remove(), { once: true });
      splash.classList.add("splash-hidden");
    }
  });
});
