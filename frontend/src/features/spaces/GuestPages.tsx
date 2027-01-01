import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { ApiError, getMessage } from "../../api/client";
import { createGuestCatch, sendEmptyDay } from "../../api/sharedCatches";
import { getSpaceOrKnown, type SpaceDetails } from "../../api/spaces";
import {
  ErrorText,
  Field,
  Form,
  LoadError,
  Loading,
  useLoad,
  useTitle,
} from "../../components/ui";
import type { LoginState } from "../account/LoginPages";
import { useSession } from "../account/session";
import {
  Audience,
  FishFields,
  getEmptyFields,
  getFieldErrors,
  LocationChoice,
  PhotoField,
  PositionField,
  useFieldErrors,
} from "../catches/CatchFormPages";
import { checkFields } from "../catches/checkFields";
import {
  clearDraft,
  createSubmissionId,
  loadDraft,
  saveDraft,
  toForm,
  type CatchFields,
} from "../catches/draft";
import { getToday } from "../catches/text";
import { isTemporary } from "../catches/UnsentCatches";

const RETRY_DELAY = 30_000;

// Loads the vald of a page that works without an account.
function ValdLoader({
  children,
}: {
  children: (space: SpaceDetails) => ReactNode;
}) {
  const { slug = "" } = useParams();
  const { user, error: sessionError, refresh } = useSession();
  const { data, error, reload } = useLoad(slug, (signal) =>
    getSpaceOrKnown(slug, signal),
  );
  const problem = error ?? (user === undefined ? sessionError : null);
  if (problem) {
    return (
      <main className="narrow stack">
        <h1>Kunne ikke åpne siden</h1>
        <LoadError
          error={problem}
          onRetry={() => {
            void refresh();
            reload();
          }}
        />
      </main>
    );
  }
  if (!data || user === undefined) {
    return (
      <main className="narrow">
        <Loading />
      </main>
    );
  }
  return children(data);
}

// Shown after something is sent. The heading gets focus, so it is read out.
function Receipt({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus();
  }, []);
  return (
    <main className="narrow stack">
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      {children}
    </main>
  );
}

function AccountOffer({ space }: { space: SpaceDetails }) {
  const state: LoginState = { vald: { slug: space.slug, name: space.name } };
  return (
    <section className="panel stack">
      <p>
        Med en konto samler du fangstene du registrerer fra nå av, og kan rette
        dem selv.
      </p>
      <Link className="button secondary" state={state} to="/app/registrer">
        Lag konto
      </Link>
    </section>
  );
}

function GuestCatchForm({ space }: { space: SpaceDetails }) {
  const [draft] = useState(() => {
    const saved = loadDraft("guest");
    return saved?.slug === space.slug ? saved : null;
  });
  const [isRestored, setIsRestored] = useState(Boolean(draft));
  const [fields, setFields] = useState(
    () => draft ?? getEmptyFields(space.slug, ""),
  );
  const [kept, setKept] = useState("all");
  const [isBusy, setIsBusy] = useState(false);
  // Sent without coverage. It is tried again until the angler changes it.
  const [isWaiting, setIsWaiting] = useState(false);
  const [isSent, setIsSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const { errors, show, forget } = useFieldErrors(form);

  function change(values: Partial<CatchFields>) {
    forget(values);
    setIsWaiting(false);
    const next = { ...fields, ...values };
    setFields((current) => ({ ...current, ...values }));
    setKept(saveDraft("guest", next));
  }

  const isSending = useRef(false);
  async function send() {
    if (isSending.current) return;
    isSending.current = true;
    setIsBusy(true);
    setError(null);
    try {
      await createGuestCatch(space.slug, await toForm(fields));
      clearDraft("guest");
      setIsWaiting(false);
      setIsSent(true);
    } catch (caught) {
      const isLater = isTemporary(caught);
      setIsWaiting(isLater);
      if (isLater) setError(getMessage(caught));
      else if (!show(getFieldErrors(caught))) setError(getMessage(caught));
    } finally {
      isSending.current = false;
      setIsBusy(false);
    }
  }

  const latestSend = useRef(send);
  latestSend.current = send;
  useEffect(() => {
    if (!isWaiting) return;
    const retry = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void latestSend.current();
      }
    };
    const timer = setInterval(retry, RETRY_DELAY);
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", retry);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, [isWaiting]);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (show(checkFields(fields))) return;
    setKept(saveDraft("guest", fields));
    void send();
  }

  function startAgain(name: string) {
    clearDraft("guest");
    setFields(getEmptyFields(space.slug, name));
    setIsRestored(false);
    setIsWaiting(false);
    setIsSent(false);
    setError(null);
  }

  if (isSent) {
    return (
      <Receipt title="Fangsten er sendt">
        <p>{space.name} ser på den før den blir med i fangstlista.</p>
        <button
          className="button"
          onClick={() => {
            startAgain(fields.name);
            window.scrollTo(0, 0);
          }}
          type="button"
        >
          Registrer en til
        </button>
        <AccountOffer space={space} />
        <Link to={`/app/vald/${space.slug}`}>Til {space.name}</Link>
      </Receipt>
    );
  }
  return (
    <main className="narrow">
      <form
        className="stack"
        noValidate
        onSubmit={handleSubmit}
        ref={form}
      >
        <Link to={`/app/vald/${space.slug}`}>Til {space.name}</Link>
        <h1>Registrer fangst i {space.name}</h1>
        {isRestored && (
          <section className="panel notice stack">
            <p>Du har en fangst som ikke er sendt. Den er hentet fram igjen.</p>
            <button
              className="button secondary"
              disabled={isBusy}
              onClick={() => startAgain("")}
              type="button"
            >
              Slett den og start på nytt
            </button>
          </section>
        )}
        {/* Nothing can change while it is being sent. */}
        <fieldset className="stack" disabled={isBusy}>
          <PhotoField
            onChange={(photo) => change({ photo })}
            photo={fields.photo}
          />
          <FishFields
            errors={errors}
            fields={fields}
            onChange={change}
            species={space.species}
          />
          <h2>Hvor den ble tatt</h2>
          <PositionField fields={fields} onChange={change} space={space} />
          {fields.latitude !== null && (
            <LocationChoice
              fields={fields}
              isGuest
              onChange={change}
              space={space}
            />
          )}
        </fieldset>
        <Audience space={space} />
        <small>
          Du kan ikke rette fangsten selv etter at den er sendt.{" "}
          <Link to="/app/personvern">Slik behandler vi opplysningene</Link>
        </small>
        {error && (
          <div role="alert">
            <p className="errorText">{error}</p>
            {isWaiting && (
              <p>
                {kept === "nothing"
                  ? "Behold siden åpen. Da sendes fangsten når du har dekning."
                  : "Fangsten er ikke sendt ennå. Den sendes når du har dekning og denne siden er åpen."}
                {kept === "withoutPhoto" &&
                  " Lukker du siden, må du legge til bildet på nytt."}
              </p>
            )}
          </div>
        )}
        <button className="button" disabled={isBusy} type="submit">
          {isBusy ? "Sender…" : isWaiting ? "Prøv å sende nå" : "Send fangsten"}
        </button>
      </form>
    </main>
  );
}

export function GuestCatchPage() {
  useTitle("Registrer fangst");
  const { user } = useSession();
  return (
    <ValdLoader>
      {(space) =>
        space.allowed.includes("catches.submit") ? (
          <Navigate replace to={`/app/ny-fangst?sted=${space.slug}`} />
        ) : user || !space.guestReports ? (
          <Navigate replace to={`/app/vald/${space.slug}`} />
        ) : (
          <GuestCatchForm key={space.slug} space={space} />
        )
      }
    </ValdLoader>
  );
}

function EmptyDayForm({ space }: { space: SpaceDetails }) {
  const { user } = useSession();
  const isMember = space.allowed.includes("emptyDays.submit");
  const [submissionId] = useState(createSubmissionId);
  const [isSent, setIsSent] = useState(false);
  const home = isMember
    ? `/app/sted/${space.slug}`
    : `/app/vald/${space.slug}`;

  if (isSent) {
    return (
      <Receipt title="Takk, det er registrert">
        <p>{space.name} vet nå at du har fisket uten å få noe.</p>
        {!isMember && <AccountOffer space={space} />}
        <Link to={home}>Til {space.name}</Link>
      </Receipt>
    );
  }
  return (
    <main className="narrow stack">
      <Link to={home}>Til {space.name}</Link>
      <h1>Ingen fangst i {space.name}</h1>
      <p>Da vet valdet at det er fisket her, også når ingen fikk fisk.</p>
      <Form
        onSubmit={async ({ name, date }) => {
          await sendEmptyDay(space.slug, { name, date, submissionId });
          setIsSent(true);
        }}
        submitLabel="Send"
      >
        <Field
          autoComplete="name"
          defaultValue={isMember ? user?.name : ""}
          hint="Bare de som styrer valdet, ser navnet."
          label="Fisker"
          maxLength={100}
          name="name"
        />
        <Field
          defaultValue={getToday()}
          label="Dato"
          max={getToday()}
          name="date"
          type="date"
        />
      </Form>
      {!isMember && (
        <Link to="/app/personvern">Slik behandler vi opplysningene</Link>
      )}
    </main>
  );
}

export function EmptyDayPage() {
  useTitle("Ingen fangst");
  return (
    <ValdLoader>
      {(space) =>
        space.allowed.includes("emptyDays.submit") || space.guestReports ? (
          <EmptyDayForm key={space.slug} space={space} />
        ) : space.type === "vald" ? (
          <Navigate replace to={`/app/vald/${space.slug}`} />
        ) : (
          <main className="narrow">
            <ErrorText>Dette gjelder bare vald.</ErrorText>
          </main>
        )
      }
    </ValdLoader>
  );
}
