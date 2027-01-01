import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import {
  deleteCatch,
  getCatch,
  removeCatch,
  reviewCatch,
  type SharedCatch,
  type Status,
} from "../../api/sharedCatches";
import {
  ConfirmButton,
  ErrorText,
  LoadError,
  Loading,
  useAction,
  useLoad,
  useTitle,
} from "../../components/ui";
import { formatDate } from "../spaces/text";
import { getMapPath, getView, saveView } from "./lastView";
import { PositionMap } from "./maps";
import {
  BAIT_NAMES,
  formatLength,
  getTitle,
  ORIGIN_NAMES,
  SEX_NAMES,
  STATUS_NAMES,
} from "./text";

const getSpacePath = (item: SharedCatch) =>
  item.space ? `/app/sted/${item.space.slug}` : "/app/fangster";

function getLocationText(item: SharedCatch) {
  if (item.location === "none") return "Ikke oppgitt";
  if (!item.position) return "Skjult av den som registrerte fangsten";
  if (item.location === "exact") return "Vises på kartet";
  if (!item.space) return "Bare du ser stedet";
  const isVald = item.space.type === "vald";
  if (item.isMine) {
    return isVald
      ? "Skjult. Bare du og de som godkjenner, ser det"
      : "Skjult. Bare du ser det";
  }
  return "Skjult for andre. Du ser det fordi du godkjenner fangster";
}

function Facts({ item }: { item: SharedCatch }) {
  const bait = item.bait && BAIT_NAMES[item.bait];
  const facts: Array<[string, string | null | false]> = [
    ["Fisker", item.name ?? "Ikke oppgitt"],
    ["Dato", formatDate(item.date)],
    ["Lengde", item.length !== null && formatLength(item.length)],
    ["Kjønn", item.sex && SEX_NAMES[item.sex]],
    ["Type", item.origin && ORIGIN_NAMES[item.origin]],
    ["Agn", [bait, item.baitInfo].filter(Boolean).join(", ")],
    [
      "Sluppet ut",
      item.released !== null && (item.released ? "Ja" : "Nei"),
    ],
    ["Sted", getLocationText(item)],
    ["Registrert i", item.space?.name ?? "Ingen steder. Bare du ser fangsten"],
  ];
  return (
    <dl className="panel facts">
      {facts.map(
        ([name, value]) =>
          value && (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

function StatusNotice({ item }: { item: SharedCatch }) {
  if (!item.status || item.status === "approved") return null;
  return (
    <section className="panel notice" role="status">
      <strong>{STATUS_NAMES[item.status]}</strong>
      {item.status === "waiting" && item.isMine && (
        <p>Bare du og de som godkjenner i {item.space?.name}, ser den nå.</p>
      )}
      {item.reviewNote && <p>{item.reviewNote}</p>}
      {item.status === "returned" && item.can.edit && item.isMine && (
        <p>Rett fangsten, så blir den sendt på nytt.</p>
      )}
    </section>
  );
}

function ModerationNotice({ item }: { item: SharedCatch }) {
  if (!item.moderation) return null;
  const isPhoto = item.moderation === "photo_hidden";
  return (
    <section className="panel notice" role="status">
      <strong>
        {isPhoto
          ? "Bildet er skjult etter en rapport"
          : "Fangsten er skjult etter en rapport"}
      </strong>
      <p>{item.moderationNote}</p>
      <p>
        {isPhoto
          ? "Bare du ser bildet. Du kan bytte det ut med et annet."
          : "Bare du ser den."}
      </p>
    </section>
  );
}

function Review({ item }: { item: SharedCatch }) {
  const navigate = useNavigate();
  const { isBusy, error, run } = useAction();
  const [note, setNote] = useState("");
  const [isAnswering, setIsAnswering] = useState(false);

  async function answer(status: Status) {
    await reviewCatch(item.id, { status, revision: item.revision ?? 0, note });
    await navigate(`${getSpacePath(item)}/godkjenn`, { replace: true });
  }
  const send = (status: Status) => void run(() => answer(status));

  return (
    <section aria-label="Godkjenning" className="stack">
      <ErrorText>{error}</ErrorText>
      {item.isFromGuest && (
        <p>
          Sendt uten konto, så ingen har bekreftet navnet. Er noe feil, retter
          du det selv før du godkjenner.
        </p>
      )}
      {isAnswering ? (
        <>
          <div className="field">
            <label htmlFor="note">Beskjed til den som registrerte</label>
            <input
              autoFocus
              id="note"
              maxLength={500}
              onChange={(event) => setNote(event.target.value)}
              value={note}
            />
          </div>
          <button
            className="button"
            disabled={isBusy}
            onClick={() => send("returned")}
            type="button"
          >
            Send tilbake for retting
          </button>
          <button
            className="button danger"
            disabled={isBusy}
            onClick={() => send("rejected")}
            type="button"
          >
            Avvis
          </button>
          <button
            className="button secondary"
            disabled={isBusy}
            onClick={() => setIsAnswering(false)}
            type="button"
          >
            Avbryt
          </button>
        </>
      ) : (
        <>
          <button
            className="button"
            disabled={isBusy}
            onClick={() => send("approved")}
            type="button"
          >
            Godkjenn
          </button>
          {item.can.return ? (
            <button
              className="button secondary"
              disabled={isBusy}
              onClick={() => setIsAnswering(true)}
              type="button"
            >
              Send tilbake eller avvis
            </button>
          ) : (
            <ConfirmButton
              confirmLabel="Ja, avvis"
              label="Avvis"
              onConfirm={async () => answer("rejected")}
              question={
                item.isFromGuest
                  ? "Fangsten og bildet blir slettet for godt."
                  : "Fangsten blir ikke vist. Den har ingen eier som kan rette den."
              }
            />
          )}
        </>
      )}
    </section>
  );
}

export function CatchPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { data: item, error, reload } = useLoad(id, (signal) =>
    getCatch(id, signal),
  );
  useTitle(item ? getTitle(item) : "Fangst");

  if (error) {
    const isMissing = error instanceof ApiError && error.status === 404;
    return (
      <main className="stack">
        <h1>{isMissing ? "Fant ikke fangsten" : "Kunne ikke åpne fangsten"}</h1>
        {isMissing ? (
          <p>Den finnes ikke, eller du har ikke tilgang.</p>
        ) : (
          <LoadError error={error} onRetry={reload} />
        )}
        <Link to="/app">Mine grupper og vald</Link>
      </main>
    );
  }
  if (!item) {
    return (
      <main>
        <Loading />
      </main>
    );
  }

  const place = item.space?.name ?? "Mine fangster";
  return (
    <main className="stack">
      <Link
        onClick={() =>
          item.space &&
          getView(item.space.slug).id !== item.id &&
          // The map then moves to this catch.
          saveView(item.space.slug, { id: item.id, query: "" })
        }
        to={item.space ? getMapPath(item.space.slug, item.id) : "/app/fangster"}
      >
        Til {place}
      </Link>
      {item.photo && (
        <img
          alt={`${item.speciesName ?? "Fisk"}${item.name ? ` registrert av ${item.name}` : ""}`}
          className="catchPhoto"
          src={item.photo}
        />
      )}
      <h1>{getTitle(item)}</h1>
      <ModerationNotice item={item} />
      <StatusNotice item={item} />
      {item.can.review && item.status === "waiting" && <Review item={item} />}
      <Facts item={item} />
      {item.position && (
        <PositionMap
          isHidden={item.location === "hidden"}
          position={item.position}
        />
      )}
      {item.can.edit && (
        <Link className="button secondary" to="rediger">
          {item.isMine ? "Endre fangsten" : "Rett fangsten"}
        </Link>
      )}
      {item.can.remove && item.space && (
        <ConfirmButton
          confirmLabel="Ja, fjern den"
          label={`Fjern fra ${item.space.name}`}
          onConfirm={async () => {
            await removeCatch(item.id);
            await navigate(getSpacePath(item), { replace: true });
          }}
          question={
            item.isFromGuest
              ? "Fangsten er sendt uten konto, så den blir slettet for godt."
              : "Ingen andre ser den lenger. Den som registrerte fangsten, har den fortsatt."
          }
        />
      )}
      {item.can.delete && (
        <ConfirmButton
          confirmLabel="Ja, slett for godt"
          label="Slett fangsten"
          onConfirm={async () => {
            await deleteCatch(item.id);
            await navigate("/app/fangster", { replace: true });
          }}
          question="Fangsten og bildet blir borte for alle, også deg."
        />
      )}
      {item.can.report && <Link to="rapporter">Rapporter eller blokker</Link>}
    </main>
  );
}
