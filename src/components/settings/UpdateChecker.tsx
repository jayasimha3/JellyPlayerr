import { useState } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import Modal from "../ui/Modal";

interface AvailableUpdate {
  version: string;
  release_url: string;
}

type State =
  | { status: "idle" | "checking" | "current" }
  | { status: "available"; update: AvailableUpdate; error?: string }
  | { status: "installing"; update: AvailableUpdate; percent: number }
  | { status: "error"; error: string };

const noop = () => {};

const linkClass = "cursor-pointer transition-colors hover:text-accent";

/**
 * The tail of the About footer's version line: a manual "is there a newer
 * release?" check that turns into the result, and into the install action
 * when there is one — see src-tauri/src/updater.rs.
 */
export default function UpdateChecker({ label }: { label: string }) {
  const [state, setState] = useState<State>({ status: "idle" });

  async function check() {
    setState({ status: "checking" });
    try {
      const update = await invoke<AvailableUpdate | null>("check_for_update");
      setState(update ? { status: "available", update } : { status: "current" });
    } catch (err) {
      setState({ status: "error", error: String(err) });
    }
  }

  async function install(update: AvailableUpdate) {
    setState({ status: "installing", update, percent: 0 });
    const progress = new Channel<number>((percent) =>
      setState({ status: "installing", update, percent }),
    );
    try {
      // The app relaunches itself on success, so there's nothing to do after.
      await invoke("install_update", { progress });
    } catch (err) {
      setState({ status: "available", update, error: String(err) });
    }
  }

  const available = state.status === "available" || state.status === "installing" ? state.update : null;
  const error = state.status === "available" || state.status === "error" ? state.error : undefined;

  return (
    <>
      <p className="text-xs font-medium text-text-muted">
        {label}
        <span className="text-text-faint"> · </span>
        {available ? (
          <>
            <button type="button" className={`${linkClass} text-accent`} onClick={() => install(available)}>
              Update to {available.version}
            </button>
            <span className="text-text-faint"> · </span>
            <button type="button" className={`${linkClass} text-text-faint`} onClick={() => openUrl(available.release_url)}>
              Release notes
            </button>
          </>
        ) : state.status === "checking" ? (
          <span className="text-text-faint">Checking…</span>
        ) : state.status === "current" ? (
          <span className="text-text-faint">Up to date</span>
        ) : (
          <button type="button" className={`${linkClass} text-text-faint`} onClick={check}>
            {state.status === "error" ? "Check failed, retry" : "Check for updates"}
          </button>
        )}
      </p>
      {error && <p className="text-xs text-danger">{error}</p>}

      {/* Blocks the app while installing: it's about to restart. */}
      {state.status === "installing" && (
        <Modal closing={false} onRequestClose={noop} onExited={noop}>
          <div className="flex w-80 max-w-full flex-col gap-3 rounded-xl border border-border bg-surface p-5">
            <p className="text-sm text-text">
              {state.percent < 100 ? `Downloading ${state.update.version}… ${state.percent}%` : "Installing…"}
            </p>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-raised">
              <div className="h-full bg-accent transition-[width]" style={{ width: `${state.percent}%` }} />
            </div>
            <p className="text-xs text-text-faint">JellyPlayerr will restart when it's done.</p>
          </div>
        </Modal>
      )}
    </>
  );
}
