import { useEffect, useRef } from "react";
import { useBlocker } from "react-router-dom";

// Asks before the person leaves a page with changes that are not saved.
// Call allowLeaving() when they are saved and the page moves on by itself.
export function useUnsavedChanges(isChanged: boolean) {
  const isLeaving = useRef(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isChanged &&
      !isLeaving.current &&
      currentLocation.pathname !== nextLocation.pathname,
  );

  // Closing the tab or loading it again. The browser asks in its own words.
  useEffect(() => {
    if (!isChanged) return;
    const ask = (event: BeforeUnloadEvent) => {
      if (!isLeaving.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [isChanged]);

  const isAsking = blocker.state === "blocked";
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (isAsking) dialog.current?.showModal();
    else dialog.current?.close();
  }, [isAsking]);

  return {
    allowLeaving: () => {
      isLeaving.current = true;
    },
    unsavedDialog: (
      <dialog
        aria-labelledby="unsavedTitle"
        className="dialog"
        onCancel={(event) => {
          event.preventDefault(); // Esc is the same as staying.
          blocker.reset?.();
        }}
        ref={dialog}
      >
        <div className="stack">
          <h2 id="unsavedTitle">Du har endringer som ikke er lagret</h2>
          <button
            autoFocus
            className="button"
            onClick={() => blocker.reset?.()}
            type="button"
          >
            Bli på siden
          </button>
          <button
            className="button danger"
            onClick={() => blocker.proceed?.()}
            type="button"
          >
            Gå uten å lagre
          </button>
        </div>
      </dialog>
    ),
  };
}
