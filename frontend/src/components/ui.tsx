import {
  useEffect,
  useId,
  useState,
  type FormEvent,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { getMessage } from "../api/client";

export function useTitle(title: string) {
  useEffect(() => {
    document.title = `${title} – Der tok an!`;
  }, [title]);
}

// Runs one action at a time, so a double tap does not send twice.
export function useAction() {
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(getMessage(caught));
    } finally {
      setIsBusy(false);
    }
  }

  return { isBusy, error, run };
}

// Loads when the page opens and again when reload() is called or key changes.
export function useLoad<T>(
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
) {
  const [state, setState] = useState<{
    key: string;
    data?: T;
    error?: unknown;
  }>({ key });
  const [count, setCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).then(
      (data) => !controller.signal.aborted && setState({ key, data }),
      (error: unknown) =>
        !controller.signal.aborted && setState({ key, error }),
    );
    return () => controller.abort();
    // load is a new function on every render. key says when it matters.
  }, [key, count]);

  // Never show one group's data under another group's address.
  const current = state.key === key ? state : { key };
  return {
    data: current.data,
    error: current.error,
    reload: () => setCount((value) => value + 1),
  };
}

export function Loading() {
  return <p role="status">Laster…</p>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? (
    <p className="errorText" role="alert">
      {children}
    </p>
  ) : null;
}

export function LoadError({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  return (
    <div className="stack">
      <ErrorText>{getMessage(error)}</ErrorText>
      <button className="button secondary" onClick={onRetry} type="button">
        Prøv igjen
      </button>
    </div>
  );
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
  error?: string;
};

// The same id for a message everywhere, so a field can point to it.
export function FieldError({ id, children }: { id: string; children?: string }) {
  return children ? (
    <p className="errorText" id={`${id}-error`}>
      {children}
    </p>
  ) : null;
}

// What an input or select needs to be read out with its message.
export const getErrorProps = (id: string, error?: string, hint?: string) => ({
  "aria-describedby":
    [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ") ||
    undefined,
  "aria-invalid": error ? true : undefined,
});

export function Field({ label, hint, error, ...input }: FieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        {...getErrorProps(id, error, hint)}
        id={id}
        required
        {...input}
      />
      <FieldError id={id}>{error}</FieldError>
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

type FormProps = {
  submitLabel: string;
  // For something that cannot be undone, and until the person has confirmed it.
  isDanger?: boolean;
  isReady?: boolean;
  onSubmit: (values: Record<string, string>) => Promise<void>;
  children: ReactNode;
};

export function Form(props: FormProps) {
  const {
    submitLabel,
    isDanger = false,
    isReady = true,
    onSubmit,
    children,
  } = props;
  const { isBusy, error, run } = useAction();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(
      [...new FormData(event.currentTarget)].map(([key, value]) => [
        key,
        String(value),
      ]),
    );
    void run(() => onSubmit(values));
  }

  return (
    <form className="stack" onSubmit={handleSubmit}>
      {children}
      <ErrorText>{error}</ErrorText>
      <button
        className={isDanger ? "button danger" : "button"}
        disabled={isBusy || !isReady}
        type="submit"
      >
        {isBusy ? "Vent litt…" : submitLabel}
      </button>
    </form>
  );
}

type ConfirmButtonProps = {
  label: string;
  question: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
};

// Asks once more before something that is hard to take back.
export function ConfirmButton(props: ConfirmButtonProps) {
  const { label, question, confirmLabel, onConfirm } = props;
  const [isAsking, setIsAsking] = useState(false);
  const { isBusy, error, run } = useAction();

  if (!isAsking) {
    return (
      <button
        className="button danger"
        onClick={() => setIsAsking(true)}
        type="button"
      >
        {label}
      </button>
    );
  }
  return (
    <div aria-label={label} className="panel stack" role="group">
      <p>{question}</p>
      <ErrorText>{error}</ErrorText>
      <button
        autoFocus
        className="button danger"
        disabled={isBusy}
        onClick={() => void run(onConfirm)}
        type="button"
      >
        {confirmLabel}
      </button>
      <button
        className="button secondary"
        disabled={isBusy}
        onClick={() => setIsAsking(false)}
        type="button"
      >
        Avbryt
      </button>
    </div>
  );
}
