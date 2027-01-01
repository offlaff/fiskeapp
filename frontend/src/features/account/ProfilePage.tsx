import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, apiFile, saveFile } from "../../api/client";
import {
  ConfirmButton,
  ErrorText,
  Field,
  Form,
  useAction,
  useTitle,
} from "../../components/ui";
import { clearDraft } from "../catches/draft";
import { clearUnsent } from "../catches/unsent";
import { useUnsent } from "../catches/UnsentCatches";
import { useSession, useUser } from "./session";

export function VerifyNotice() {
  const user = useUser();
  const [isSent, setIsSent] = useState(false);
  const { isBusy, error, run } = useAction();
  if (user.emailVerified) return null;
  return (
    <section className="panel notice stack">
      <p>
        E-posten din er ikke bekreftet. Det må den være før du kan bli med flere
        steder eller lage en gruppe.
      </p>
      <ErrorText>{error}</ErrorText>
      {isSent ? (
        <p role="status">Vi har sendt en lenke til {user.email}.</p>
      ) : (
        <button
          className="button secondary"
          disabled={isBusy}
          onClick={() =>
            void run(async () => {
              await api("POST", "/auth/verification");
              setIsSent(true);
            })
          }
          type="button"
        >
          Send lenke til {user.email}
        </button>
      )}
    </section>
  );
}

export function DownloadData() {
  const [isSaved, setIsSaved] = useState(false);
  const { isBusy, error, run } = useAction();
  return (
    <section className="panel stack">
      <h2>Last ned dataene dine</h2>
      <p>
        En zip-fil med kontoen, fangstene og bildene dine. Den inneholder også
        steder du har skjult.
      </p>
      <ErrorText>{error}</ErrorText>
      {isSaved && <p role="status">Fila er lastet ned.</p>}
      <button
        className="button secondary"
        disabled={isBusy}
        onClick={() =>
          void run(async () => {
            setIsSaved(false);
            saveFile(await apiFile("POST", "/me/download"), "der-tok-an.zip");
            setIsSaved(true);
          })
        }
        type="button"
      >
        {isBusy ? "Henter alt…" : "Last ned"}
      </button>
    </section>
  );
}

export function ProfilePage() {
  useTitle("Meg");
  const user = useUser();
  const { setUser } = useSession();
  const navigate = useNavigate();
  const [isChanged, setIsChanged] = useState(false);
  const { isBusy, error, run } = useAction();
  const { items } = useUnsent();

  async function logOut() {
    await api("POST", "/auth/logout");
    clearDraft(user.id);
    clearUnsent(user.id);
    await navigate("/app/logg-inn", { replace: true });
    setUser(null);
  }

  return (
    <main className="stack">
      <h1>{user.name}</h1>
      <p>{user.email}</p>
      <VerifyNotice />
      <ul className="panel list">
        {user.openCaseCount !== undefined && (
          <li>
            <Link className="listRow" to="/app/saker">
              <span className="grow">Rapporter å behandle</span>
              <span className="tag">{user.openCaseCount}</span>
            </Link>
          </li>
        )}
        <li>
          <Link className="listRow" to="/app/trygghet">
            <span className="grow">Trygghet: blokkerte og dine rapporter</span>
          </Link>
        </li>
      </ul>
      <section className="panel stack">
        <h2>Bytt passord</h2>
        {isChanged ? (
          <p role="status">
            Passordet er byttet. Andre enheter er logget ut.
          </p>
        ) : (
          <Form
            onSubmit={async (values) => {
              await api("POST", "/auth/password", values);
              setIsChanged(true);
            }}
            submitLabel="Bytt passord"
          >
            <Field
              autoComplete="current-password"
              label="Passordet du har nå"
              name="currentPassword"
              type="password"
            />
            <Field
              autoComplete="new-password"
              hint="Minst 8 tegn."
              label="Nytt passord"
              minLength={8}
              name="newPassword"
              type="password"
            />
          </Form>
        )}
      </section>
      <DownloadData />
      <ul className="panel list">
        <li>
          <Link className="listRow" to="/app/personvern">
            Personvern
          </Link>
        </li>
        <li>
          <Link className="listRow" to="/app/slett-konto">
            Slett kontoen
          </Link>
        </li>
      </ul>
      <ErrorText>{error}</ErrorText>
      {items.length > 0 ? (
        <ConfirmButton
          confirmLabel="Ja, slett og logg ut"
          label="Logg ut"
          onConfirm={logOut}
          question={`Du har ${items.length === 1 ? "en fangst" : `${items.length} fangster`} som ikke er sendt. Logger du ut nå, blir ${items.length === 1 ? "den" : "de"} slettet fra telefonen.`}
        />
      ) : (
        <button
          className="button secondary"
          disabled={isBusy}
          onClick={() => void run(logOut)}
          type="button"
        >
          Logg ut
        </button>
      )}
    </main>
  );
}
