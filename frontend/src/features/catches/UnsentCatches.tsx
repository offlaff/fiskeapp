import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useLocation } from "react-router-dom";
import { ApiError, getMessage } from "../../api/client";
import { createCatch, type SharedCatch } from "../../api/sharedCatches";
import { ConfirmButton, ErrorText } from "../../components/ui";
import { useSession, useUser } from "../account/session";
import { toForm, type CatchFields } from "./draft";
import { formatDay } from "./text";
import { loadUnsent, saveUnsent, type UnsentCatch } from "./unsent";

const RETRY_DELAY = 60_000;

type Unsent = {
  items: UnsentCatch[];
  isSending: boolean;
  sentCount: number; // Sent in the background since the app was opened
  // False when the phone has no room. The catch must then stay in the form.
  keep: (fields: CatchFields) => boolean;
  // Undefined when it is no longer waiting, because it was sent or deleted.
  send: (submissionId: string) => Promise<SharedCatch | undefined>;
  sendAll: () => Promise<void>;
  remove: (submissionId: string) => void;
};

const UnsentContext = createContext<Unsent | null>(null);

export function useUnsent() {
  const unsent = useContext(UnsentContext);
  if (!unsent) throw new Error("UnsentProvider is missing");
  return unsent;
}

// No answer, or trouble on the server. The same catch may well go through later.
export function isTemporary(error: unknown) {
  return (
    !(error instanceof ApiError) ||
    error.status === 0 ||
    error.status === 401 ||
    error.status === 429 ||
    error.status >= 500
  );
}

// Keeps catches until the server has them, and sends them when there is
// coverage and the app is open. The server recognises a catch it already has.
export function UnsentProvider({ children }: { children: ReactNode }) {
  const { id: userId } = useUser();
  const { setUser } = useSession();
  const [items, setItems] = useState(() => loadUnsent(userId));
  const [isSending, setIsSending] = useState(false);
  const [sentCount, setSentCount] = useState(0);
  // One at a time, so that a slow connection is not shared by several photos.
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  // The phone's storage is the truth, because another tab may have changed it.
  const change = useCallback(
    (update: (items: UnsentCatch[]) => UnsentCatch[]) => {
      const isSaved = saveUnsent(userId, update(loadUnsent(userId)));
      setItems(loadUnsent(userId));
      return isSaved;
    },
    [userId],
  );

  const remove = useCallback(
    (submissionId: string) => {
      change((all) =>
        all.filter(({ fields }) => fields.submissionId !== submissionId),
      );
    },
    [change],
  );

  const keep = useCallback(
    (fields: CatchFields) =>
      change((all) => [
        ...all.filter((item) => item.fields.submissionId !== fields.submissionId),
        { fields, error: null },
      ]),
    [change],
  );

  const send = useCallback(
    (submissionId: string) => {
      const attempt = async () => {
        const item = loadUnsent(userId).find(
          ({ fields }) => fields.submissionId === submissionId,
        );
        if (!item) return undefined;
        try {
          const saved = await createCatch(
            item.fields.slug,
            await toForm(item.fields),
          );
          remove(submissionId);
          return saved;
        } catch (error) {
          if (!isTemporary(error)) {
            change((all) =>
              all.map((other) =>
                other.fields.submissionId === submissionId
                  ? { ...other, error: getMessage(error) }
                  : other,
              ),
            );
          }
          // It is sent after the next login.
          if (error instanceof ApiError && error.status === 401) setUser(null);
          throw error;
        }
      };
      const result = queue.current.then(attempt);
      queue.current = result.catch(() => undefined);
      return result;
    },
    [change, remove, setUser, userId],
  );

  const isSendingAll = useRef(false);
  const sendAll = useCallback(async () => {
    if (isSendingAll.current) return;
    isSendingAll.current = true;
    setIsSending(true);
    try {
      for (const { fields, error } of loadUnsent(userId)) {
        if (error) continue;
        try {
          if (await send(fields.submissionId)) {
            setSentCount((count) => count + 1);
          }
        } catch (caught) {
          // The next ones would meet the same trouble.
          if (isTemporary(caught)) throw caught;
        }
      }
    } finally {
      isSendingAll.current = false;
      setIsSending(false);
    }
  }, [send, userId]);

  const isWaiting = items.some(({ error }) => !error);
  useEffect(() => {
    if (!isWaiting) return;
    const retry = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        sendAll().catch(() => undefined); // The notice says that it waits.
      }
    };
    retry();
    const timer = setInterval(retry, RETRY_DELAY);
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", retry);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, [isWaiting, sendAll]);

  const value = useMemo(
    () => ({ items, isSending, sentCount, keep, send, sendAll, remove }),
    [items, isSending, sentCount, keep, send, sendAll, remove],
  );
  return (
    <UnsentContext.Provider value={value}>{children}</UnsentContext.Provider>
  );
}

const getCount = (count: number) =>
  count === 1 ? "1 fangst" : `${count} fangster`;

// On every page behind the login, so that a catch is not forgotten.
export function UnsentNotice() {
  const { items, isSending, sentCount, sendAll } = useUnsent();
  const { pathname } = useLocation();
  const [error, setError] = useState<string | null>(null);

  // Says so once, until the person goes to another page.
  const [seenCount, setSeenCount] = useState(0);
  const latest = useRef(sentCount);
  latest.current = sentCount;
  useEffect(() => {
    setSeenCount(latest.current);
    setError(null);
  }, [pathname]);

  const waiting = items.filter((item) => !item.error).length;
  const refused = items.length - waiting;
  const sent = sentCount - seenCount;
  return (
    <div role="status">
      {items.length > 0 ? (
        <div className="unsentNotice">
          <span className="grow">
            <strong>{getCount(items.length)} er ikke sendt.</strong>{" "}
            {error ??
              (refused > 0
                ? `${getCount(refused)} må rettes først.`
                : `${waiting === 1 ? "Den" : "De"} sendes når du har dekning og siden er åpen.`)}
          </span>
          {waiting > 0 && (
            <button
              className="button"
              disabled={isSending}
              onClick={() => {
                setError(null);
                sendAll().catch((caught: unknown) =>
                  setError(getMessage(caught)),
                );
              }}
              type="button"
            >
              {isSending ? "Sender…" : "Send nå"}
            </button>
          )}
          {pathname !== "/app/fangster" && (
            <Link className="button secondary" to="/app/fangster">
              Se {items.length === 1 ? "fangsten" : "fangstene"}
            </Link>
          )}
        </div>
      ) : (
        sent > 0 && (
          <p className="unsentNotice isSent">
            {sent === 1 ? "Fangsten" : getCount(sent)} er sendt.
          </p>
        )
      )}
    </div>
  );
}

function describe({ weight, length, date, name }: CatchFields) {
  return [weight && `${weight} kg`, length && `${length} cm`, name, formatDay(date)]
    .filter(Boolean)
    .join(", ");
}

// First under "Mine fangster".
export function UnsentList() {
  const { items, isSending, remove } = useUnsent();
  const { spaces } = useUser();
  if (items.length === 0) return null;
  return (
    <section className="stack">
      <h2>Ikke sendt ennå</h2>
      {items.map(({ fields, error }) => (
        <div className="panel stack" key={fields.submissionId}>
          {fields.photo && (
            <img alt="" className="catchPhoto unsentPhoto" src={fields.photo} />
          )}
          <div>
            <strong>{describe(fields)}</strong>
            <small>
              Til {spaces.find(({ slug }) => slug === fields.slug)?.name ??
                "et sted du ikke lenger er med"}
            </small>
          </div>
          <ErrorText>{error}</ErrorText>
          {error && (
            <Link
              className="button"
              to={`/app/ny-fangst?usendt=${fields.submissionId}`}
            >
              Rett og send
            </Link>
          )}
          {!isSending && (
            <ConfirmButton
              confirmLabel="Ja, slett den"
              label="Slett"
              onConfirm={async () => remove(fields.submissionId)}
              question="Fangsten er bare på denne telefonen. Den blir borte for godt."
            />
          )}
        </div>
      ))}
    </section>
  );
}
