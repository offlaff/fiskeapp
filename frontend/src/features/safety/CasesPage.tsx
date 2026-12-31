import { useState } from "react";
import { Link } from "react-router-dom";
import {
  decideCase,
  getCases,
  undoCase,
  type Case,
  type Decision,
} from "../../api/safety";
import {
  ErrorText,
  Form,
  LoadError,
  Loading,
  useAction,
  useLoad,
  useTitle,
} from "../../components/ui";
import { useSession, useUser } from "../account/session";
import { getTitle } from "../catches/text";
import { formatDate } from "../spaces/text";
import { ABOUT_NAMES, CATEGORY_NAMES, DECISION_NAMES } from "./text";

const CHOICES: Record<Decision, { label: string; help: string }> = {
  dismissed: { label: "Ingen tiltak", help: "Alt blir som det er." },
  photo_hidden: {
    label: "Skjul bildet",
    help: "Resten av fangsten vises fortsatt.",
  },
  hidden: {
    label: "Skjul fangsten",
    help: "Bare den som registrerte den, ser den.",
  },
  suspended: {
    label: "Steng kontoen",
    help: "Personen blir logget ut og kommer ikke inn igjen. Fangstene blir stående.",
  },
  handled: {
    label: "Fulgt opp utenom appen",
    help: "For eksempel at du har snakket med dem det gjelder.",
  },
};

function getHeading(item: Case) {
  if (item.catch) return getTitle(item.catch);
  if (item.kind === "user") return item.person?.name || "Uten navn";
  if (item.kind === "space") return item.space?.name ?? "";
  return "Innholdet er slettet";
}

// Hidden until asked for, since it may be something nobody wants to see.
function Photo({ src }: { src: string }) {
  const [isShown, setIsShown] = useState(false);
  return isShown ? (
    <img alt="Bildet i saken" className="catchPhoto" src={src} />
  ) : (
    <button
      className="button secondary"
      onClick={() => setIsShown(true)}
      type="button"
    >
      Vis bildet
    </button>
  );
}

function CaseDetails({ item }: { item: Case }) {
  const { catch: pin, person, space } = item;
  return (
    <>
      <div>
        <h2>{getHeading(item)}</h2>
        <small>
          {[
            pin?.name && `Fisker ${pin.name}`,
            pin && formatDate(pin.date),
            pin?.baitInfo,
            item.kind !== "space" && space && `I ${space.name}`,
          ]
            .filter(Boolean)
            .join(". ")}
        </small>
        {person && item.kind !== "user" && (
          <small>Kontoen tilhører {person.name || "en uten navn"}</small>
        )}
        {person?.isSuspended && <small>Kontoen er stengt</small>}
      </div>
      {item.reports.map((report) => (
        <div className="report" key={report.id}>
          <strong>
            {ABOUT_NAMES[report.about]}: {CATEGORY_NAMES[report.category]}
          </strong>
          {report.explanation && <p className="rules">{report.explanation}</p>}
          <small>
            Rapportert {formatDate(report.createdAt)}
            {report.isChanged && ". Endret etter det"}
          </small>
        </div>
      ))}
      {pin?.photo && <Photo src={pin.photo} />}
    </>
  );
}

function OpenCase({ item, onChange }: { item: Case; onChange: () => void }) {
  const [decision, setDecision] = useState<Decision | "">("");
  const hides = decision === "hidden" || decision === "photo_hidden";
  const decisions = item.decisions.filter(
    (value) => value !== "photo_hidden" || item.catch?.photo,
  );
  const canClose =
    item.person && !item.person.isSuspended && item.kind !== "user";
  return (
    <li className="panel stack">
      {item.isUrgent && <span className="tag urgent">Haster</span>}
      <CaseDetails item={item} />
      <Form
        onSubmit={async ({ note = "", closesAccount }) => {
          await decideCase(item, {
            decision: decision as Decision,
            note,
            closesAccount: closesAccount === "on",
          });
          onChange();
        }}
        submitLabel="Avslutt saken"
      >
        <label className="field">
          Hva gjør du med saken?
          <select
            name="decision"
            onChange={(event) => setDecision(event.target.value as Decision)}
            required
            value={decision}
          >
            <option disabled value="">
              Velg
            </option>
            {decisions.map((value) => (
              <option key={value} value={value}>
                {CHOICES[value].label}
              </option>
            ))}
          </select>
          {decision && <small>{CHOICES[decision].help}</small>}
        </label>
        {hides && (
          <label className="field">
            Begrunnelse til den som registrerte fangsten
            <textarea maxLength={500} name="note" required rows={3} />
            <small>Skriv ikke noe som røper hvem som rapporterte.</small>
          </label>
        )}
        {canClose && decision && decision !== "dismissed" && (
          <label className="checkRow">
            <input name="closesAccount" type="checkbox" />
            Steng også kontoen
          </label>
        )}
      </Form>
    </li>
  );
}

function ClosedCase({ item, onChange }: { item: Case; onChange: () => void }) {
  const { isBusy, error, run } = useAction();
  const undo = (what: "catch" | "account") =>
    void run(async () => {
      await undoCase(item, what);
      onChange();
    });
  const isHidden = item.catch && item.catch.moderation !== "visible";
  return (
    <li className="padded">
      <details>
        <summary>
          <strong>{getHeading(item)}</strong>
          <small>
            {item.decision && DECISION_NAMES[item.decision]}
            {item.resolvedAt && `, ${formatDate(item.resolvedAt)}`}
          </small>
        </summary>
        <div className="stack">
          <CaseDetails item={item} />
          <ErrorText>{error}</ErrorText>
          {isHidden && (
            <button
              className="button secondary"
              disabled={isBusy}
              onClick={() => undo("catch")}
              type="button"
            >
              {item.catch?.moderation === "hidden"
                ? "Vis fangsten igjen"
                : "Vis bildet igjen"}
            </button>
          )}
          {item.person?.isSuspended && (
            <button
              className="button secondary"
              disabled={isBusy}
              onClick={() => undo("account")}
              type="button"
            >
              Åpne kontoen igjen
            </button>
          )}
        </div>
      </details>
    </li>
  );
}

export function CasesPage() {
  useTitle("Rapporter");
  const isHandler = useUser().openCaseCount !== undefined;
  const { refresh } = useSession();
  const { data, error, reload } = useLoad("cases", getCases);
  const update = () => {
    reload();
    void refresh();
  };
  if (!isHandler) {
    return (
      <main>
        <ErrorText>Du behandler ikke rapporter.</ErrorText>
      </main>
    );
  }
  return (
    <main className="stack">
      <Link to="/app/meg">Til Meg</Link>
      <h1>Rapporter</h1>
      {error ? (
        <LoadError error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          {data.open.length === 0 ? (
            <p>Ingen saker venter.</p>
          ) : (
            <ul className="stack cases">
              {data.open.map((item) => (
                <OpenCase item={item} key={item.id} onChange={update} />
              ))}
            </ul>
          )}
          {data.closed.length > 0 && (
            <section className="stack">
              <h2>Avsluttet</h2>
              <ul className="panel list">
                {data.closed.map((item) => (
                  <ClosedCase item={item} key={item.id} onChange={update} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}
