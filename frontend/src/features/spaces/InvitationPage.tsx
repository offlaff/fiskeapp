import { Link, useLocation, useNavigate } from "react-router-dom";
import { ApiError } from "../../api/client";
import { acceptInvitation, previewInvitation } from "../../api/spaces";
import {
  ErrorText,
  LoadError,
  Loading,
  useAction,
  useLoad,
  useTitle,
} from "../../components/ui";
import { useSession } from "../account/session";
import { formatDate } from "./text";

export function InvitationPage() {
  useTitle("Invitasjon");
  // After the #, so that the token is not sent when the page is opened.
  const token = useLocation().hash.slice(1);
  const { user, refresh } = useSession();
  const navigate = useNavigate();
  const { data, error, reload } = useLoad(token, (signal) =>
    previewInvitation(token, signal),
  );
  const join = useAction();

  if (error) {
    return (
      <main className="narrow stack">
        <h1>Invitasjon</h1>
        {error instanceof ApiError && error.code === "invitation_invalid" ? (
          <>
            <ErrorText>{error.message}</ErrorText>
            <p>Be den som inviterte deg, om en ny lenke.</p>
          </>
        ) : (
          <LoadError error={error} onRetry={reload} />
        )}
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

  const isGroup = data.spaceType === "group";
  return (
    <main className="narrow stack">
      <h1>Du er invitert til {data.spaceName}</h1>
      <p>
        {data.invitedBy ? `${data.invitedBy} har invitert deg til` : "Dette er"}{" "}
        {isGroup ? "en gruppe" : "et vald"} med {data.memberCount}{" "}
        {data.memberCount === 1 ? "medlem" : "medlemmer"}.
      </p>
      <p className="panel">
        {isGroup
          ? "Bare medlemmer ser gruppa. De andre ser navnet ditt når du blir med."
          : "Administratorene ser navnet og e-posten din når du blir med."}
      </p>
      <ErrorText>{join.error}</ErrorText>
      {user ? (
        <button
          className="button"
          disabled={join.isBusy}
          onClick={() =>
            void join.run(async () => {
              const space = await acceptInvitation(token);
              await refresh();
              void navigate(`/app/sted/${space.slug}`, { replace: true });
            })
          }
          type="button"
        >
          Bli med som {user.name}
        </button>
      ) : (
        <>
          <Link
            className="button"
            state={{ invitation: token }}
            to="/app/registrer"
          >
            Lag konto og bli med
          </Link>
          <Link
            className="button secondary"
            state={{ invitation: token }}
            to="/app/logg-inn"
          >
            Jeg har konto, logg inn
          </Link>
        </>
      )}
      <small>Invitasjonen gjelder til {formatDate(data.expiresAt)}.</small>
    </main>
  );
}
