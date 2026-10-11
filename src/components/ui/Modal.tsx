import { useCallback, useRef, useState } from "react";
import type { AnimationEvent, ReactNode } from "react";

interface ModalExit {
  /** Plays the exit animation, then calls the real onClose. Safe to call repeatedly. */
  close: () => void;
  /** Spread onto <Modal>. */
  modalProps: { closing: boolean; onRequestClose: () => void; onExited: () => void };
}

/**
 * Wraps a modal's `onClose` prop so every path that closes it (X button,
 * Cancel, backdrop click, closing itself after a successful save) plays the
 * exit animation first. Destructure the prop under another name and shadow
 * it with `close`, so existing `onClose()` call sites need no changes:
 *
 *   const { close: onClose, modalProps } = useModalExit(onCloseProp);
 */
export function useModalExit(onClose: () => void): ModalExit {
  const [closing, setClosing] = useState(false);
  // Ref so the callbacks stay stable even if the parent passes a new onClose each render.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closingRef = useRef(false);

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
  }, []);
  const onExited = useCallback(() => onCloseRef.current(), []);

  return { close, modalProps: { closing, onRequestClose: close, onExited } };
}

/**
 * Full-window dimmed backdrop with a centered panel: the backdrop fades in
 * while the panel rises and scales up into place, and both reverse on close
 * (see .modal-backdrop/.modal-panel in App.css). Clicking the backdrop
 * requests a close; clicks inside the panel don't reach it.
 *
 * Children are the panel itself (sized/styled by the caller), wrapped in an
 * animated layer that passes its size through, so an explicit-width panel
 * still shrinks to fit a narrow window as it would as a direct flex child.
 */
export default function Modal({
  closing,
  onRequestClose,
  onExited,
  children,
}: ModalExit["modalProps"] & { children: ReactNode }) {
  function handleAnimationEnd(e: AnimationEvent<HTMLDivElement>) {
    // Only the backdrop's own exit animation — the panel's animationend
    // bubbles up here too.
    if (closing && e.target === e.currentTarget) onExited();
  }

  return (
    <div
      className={`modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6 ${
        closing ? "modal-closing" : ""
      }`}
      onClick={onRequestClose}
      onAnimationEnd={handleAnimationEnd}
    >
      <div className="modal-panel flex min-w-0 max-w-full" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}
