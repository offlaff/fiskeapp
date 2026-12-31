import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  type Location,
} from "react-router-dom";
import { useState } from "react";
import { api } from "../../api/client";
import { acceptInvitation, joinSpace, type User } from "../../api/spaces";
import { Field, Form, useTitle } from "../../components/ui";
import { getHomePath } from "../spaces/lastSpace";
import { useSession } from "./session";

// Where the person was going, the invitation they are answering, or the vald
// they are joining from its own page.
export type LoginState = {
  from?: Location;
  invitation?: string;
  vald?: { slug: string; name: string };
} | null;

// Pages nobody logs in to reach. People log out from the second one.
const NOT_DESTINATIONS = /^\/app(\/meg)?\/?$/;

function useFinishLogin() {
  const { setUser, refresh } = useSession();
  const navigate = useNavigate();
  const state = useLocation().state as LoginState;

  return async (user: User) => {
    if (state?.invitation) {
      try {
        const space = await acceptInvitation(state.invitation);
        await refresh();
        void navigate(`/app/sted/${space.slug}`, { replace: true });
      } catch {
        // The account works even if the invitation does not. Its page says why.
        setUser(user);
        void navigate(`/app/invitasjon#${state.invitation}`, { replace: true });
      }
      return;
    }
    setUser(user);
    if (state?.vald) {
      const { slug } = state.vald;
      try {
        await joinSpace(slug);
        await refresh();
        void navigate(`/app/sted/${slug}`, { replace: true });
      } catch {
        // Coverage may have dropped. The vald's page has a button to try again.
        void navigate(`/app/vald/${slug}`, { replace: true });
      }
      return;
    }
    const from = state?.from;
    void navigate(
      from && !NOT_DESTINATIONS.test(from.pathname) ? from : getHomePath(user),
      { replace: true },
    );
  };
}

export function LoginPage() {
  useTitle("Logg inn");
  const state = useLocation().state as LoginState;
  const finish = useFinishLogin();
  return (
    <main className="narrow stack">
      <h1>Logg inn</h1>
      {state?.vald && <p>Så blir du med i {state.vald.name}.</p>}
      <Form
        onSubmit={async (values) =>
          finish(await api<User>("POST", "/auth/login", values))
        }
        submitLabel="Logg inn"
      >
        <Field
          autoComplete="username"
          label="E-post eller brukernavn"
          name="email"
        />
        <Field
          autoComplete="current-password"
          label="Passord"
          name="password"
          type="password"
        />
      </Form>
      <Link to="/app/glemt-passord">Glemt passordet?</Link>
      <p>
        Har du ikke konto?{" "}
        <Link state={state} to="/app/registrer">
          Lag konto
        </Link>
      </p>
    </main>
  );
}

export function RegisterPage() {
  useTitle("Lag konto");
  const state = useLocation().state as LoginState;
  const finish = useFinishLogin();
  return (
    <main className="narrow stack">
      <h1>Lag konto</h1>
      <p>
        {state?.vald && `Så blir du med i ${state.vald.name}. `}
        Du bruker samme konto i alle grupper og vald.
      </p>
      <Form
        onSubmit={async (values) =>
          finish(await api<User>("POST", "/auth/register", values))
        }
        submitLabel={
          state?.invitation || state?.vald ? "Lag konto og bli med" : "Lag konto"
        }
      >
        <Field
          autoComplete="name"
          hint={
            state?.vald
              ? "Administratorene i valdet ser navnet."
              : "De andre i gruppene dine ser navnet."
          }
          label="Navn"
          minLength={2}
          name="fullName"
        />
        <Field autoComplete="email" label="E-post" name="email" type="email" />
        <Field
          autoComplete="new-password"
          hint="Minst 8 tegn."
          label="Passord"
          minLength={8}
          name="password"
          type="password"
        />
      </Form>
      <p>
        <Link to="/app/personvern">Slik bruker vi opplysningene dine</Link>
      </p>
      <p>
        Har du konto?{" "}
        <Link state={state} to="/app/logg-inn">
          Logg inn
        </Link>
      </p>
    </main>
  );
}

export function ForgotPasswordPage() {
  useTitle("Glemt passord");
  const [isSent, setIsSent] = useState(false);
  if (isSent) {
    return (
      <main className="narrow stack">
        <h1>Sjekk e-posten din</h1>
        <p role="status">
          Hvis adressen har en konto, har vi sendt en lenke dit. Den virker i én
          time.
        </p>
      </main>
    );
  }
  return (
    <main className="narrow stack">
      <h1>Glemt passord</h1>
      <p>Skriv e-postadressen din, så sender vi en lenke til å lage et nytt.</p>
      <Form
        onSubmit={async (values) => {
          await api("POST", "/auth/forgot-password", values);
          setIsSent(true);
        }}
        submitLabel="Send lenke"
      >
        <Field autoComplete="email" label="E-post" name="email" type="email" />
      </Form>
    </main>
  );
}

export function ResetPasswordPage() {
  useTitle("Nytt passord");
  const token = useLocation().hash.slice(1);
  const { setUser } = useSession();
  const navigate = useNavigate();
  if (!token) return <Navigate replace to="/app/glemt-passord" />;
  return (
    <main className="narrow stack">
      <h1>Nytt passord</h1>
      <p>Du blir logget ut på alle enheter, og logger inn på nytt her.</p>
      <Form
        onSubmit={async ({ password }) => {
          await api("POST", "/auth/reset-password", { token, password });
          setUser(null);
          void navigate("/app/logg-inn", { replace: true });
        }}
        submitLabel="Lagre passordet"
      >
        <Field
          autoComplete="new-password"
          hint="Minst 8 tegn."
          label="Nytt passord"
          minLength={8}
          name="password"
          type="password"
        />
      </Form>
    </main>
  );
}

// Needs a tap, because some mail programs open links to check them.
export function VerifyEmailPage() {
  useTitle("Bekreft e-post");
  const token = useLocation().hash.slice(1);
  const { refresh } = useSession();
  const [isDone, setIsDone] = useState(false);
  return (
    <main className="narrow stack">
      <h1>{isDone ? "E-posten er bekreftet" : "Bekreft e-posten din"}</h1>
      {isDone ? (
        <Link className="button" to="/app">
          Gå videre
        </Link>
      ) : (
        <Form
          onSubmit={async () => {
            await api("POST", "/auth/verify-email", { token });
            await refresh();
            setIsDone(true);
          }}
          submitLabel="Bekreft"
        >
          <p>Da kan du bli med flere steder og lage egne grupper.</p>
        </Form>
      )}
    </main>
  );
}
