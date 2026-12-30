import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import { getSpace, joinSpace } from "../../api/spaces";
import {
  ErrorText,
  LoadError,
  Loading,
  useAction,
  useLoad,
  useTitle,
} from "../../components/ui";
import type { LoginState } from "../account/LoginPages";
import { useSession } from "../account/session";
import { Rules } from "./SpacePages";

// Where the QR code on the sign at a vald leads. Works without an account.
// Kept small, because people open it by the river.
export function ValdPage() {
  const { slug = "" } = useParams();
  const { user, error: sessionError, refresh } = useSession();
  const navigate = useNavigate();
  const { data: space, error, reload } = useLoad(slug, (signal) =>
    getSpace(slug, signal),
  );
  const join = useAction();
  useTitle(space?.name ?? "Vald");

  if (error || (sessionError && user === undefined)) {
    const isMissing = error instanceof ApiError && error.status === 404;
    return (
      <main className="narrow stack">
        <h1>{isMissing ? "Fant ikke valdet" : "Kunne ikke åpne siden"}</h1>
        {isMissing ? (
          <p>Adressen er feil, eller valdet er ikke her lenger.</p>
        ) : (
          <LoadError
            error={error ?? sessionError}
            onRetry={() => {
              void refresh();
              reload();
            }}
          />
        )}
      </main>
    );
  }
  if (!space || user === undefined) {
    return (
      <main className="narrow">
        <Loading />
      </main>
    );
  }
  // Someone who scans the sign on every trip goes straight to the map.
  if (space.role || space.isWaiting || space.type === "group") {
    return <Navigate replace to={`/app/sted/${space.slug}`} />;
  }

  const state: LoginState = { vald: { slug: space.slug, name: space.name } };
  return (
    <main className="narrow stack">
      <h1>{space.name}</h1>
      {space.joinPolicy === "invite" ? (
        <p>Du trenger en invitasjon for å bli med her.</p>
      ) : (
        <>
          <p>
            Bli med for å registrere fangstene dine her.
            {space.joinPolicy === "request" &&
              " En administrator må godta deg først."}
          </p>
          <ErrorText>{join.error}</ErrorText>
          {user ? (
            <button
              className="button"
              disabled={join.isBusy}
              onClick={() =>
                void join.run(async () => {
                  await joinSpace(space.slug);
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
              <Link className="button" state={state} to="/app/registrer">
                Lag konto og bli med
              </Link>
              <Link
                className="button secondary"
                state={state}
                to="/app/logg-inn"
              >
                Jeg har konto, logg inn
              </Link>
            </>
          )}
          <p className="panel">
            Administratorene i valdet ser navnet og e-posten din.{" "}
            {space.publicCatches
              ? "Godkjente fangster er åpne for alle, med navnet på fiskeren."
              : "Bare medlemmer ser fangstene."}
          </p>
        </>
      )}
      <Rules space={space} />
      {space.publicCatches && (
        <a href={`/s/${space.slug}`}>Se kartet uten å bli med</a>
      )}
      {user && <Link to="/app">Mine grupper og vald</Link>}
    </main>
  );
}
