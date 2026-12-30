import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import { ErrorText, Field, Form, useAction, useTitle } from "../../components/ui";
import { clearDraft } from "../catches/draft";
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

export function ProfilePage() {
  useTitle("Meg");
  const user = useUser();
  const { setUser } = useSession();
  const navigate = useNavigate();
  const [isChanged, setIsChanged] = useState(false);
  const { isBusy, error, run } = useAction();

  return (
    <main className="stack">
      <h1>{user.name}</h1>
      <p>{user.email}</p>
      <VerifyNotice />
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
      <ErrorText>{error}</ErrorText>
      <button
        className="button secondary"
        disabled={isBusy}
        onClick={() =>
          void run(async () => {
            await api("POST", "/auth/logout");
            clearDraft();
            await navigate("/app/logg-inn", { replace: true });
            setUser(null);
          })
        }
        type="button"
      >
        Logg ut
      </button>
    </main>
  );
}
