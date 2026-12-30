import {
  Link,
  NavLink,
  Outlet,
  useNavigate,
  useOutletContext,
  useParams,
} from "react-router-dom";
import { ApiError } from "../../api/client";
import { getSpace, joinSpace, leaveSpace, type Space } from "../../api/spaces";
import { Icon } from "../../components/Icon";
import {
  ConfirmButton,
  ErrorText,
  LoadError,
  Loading,
  useAction,
  useLoad,
  useTitle,
} from "../../components/ui";
import { useSession } from "../account/session";
import { getRoleName, getTypeName } from "./text";

type SpaceContext = { space: Space; reload: () => void };

export const useSpace = () => useOutletContext<SpaceContext>();

export function SpaceLayout() {
  const { slug = "" } = useParams();
  const { data: space, error, reload } = useLoad(slug, (signal) =>
    getSpace(slug, signal),
  );

  if (error) {
    const isMissing = error instanceof ApiError && error.status === 404;
    return (
      <main className="stack">
        <h1>{isMissing ? "Fant ikke siden" : "Kunne ikke åpne siden"}</h1>
        {isMissing ? (
          <p>Den finnes ikke, eller du har ikke tilgang.</p>
        ) : (
          <LoadError error={error} onRetry={reload} />
        )}
        <Link to="/app">Mine grupper og vald</Link>
      </main>
    );
  }
  if (!space) {
    return (
      <main>
        <Loading />
      </main>
    );
  }

  const base = `/app/sted/${space.slug}`;
  const canInvite = space.allowed.includes("invitations.manage");
  return (
    <>
      <div className="spaceHeader">
        <Link aria-label={`${space.name}. Bytt gruppe eller vald`} to="/app">
          <strong>{space.name}</strong>
          <span>
            {getTypeName(space.type)}
            {space.role &&
              ` · du er ${getRoleName(space.role, space.type).toLowerCase()}`}
          </span>
          <span className="switch">
            Bytt
            <Icon name="down" />
          </span>
        </Link>
      </div>
      {space.allowed.includes("members.view") && (
        <nav aria-label={space.name} className="tabs">
          <NavLink end to={base}>
            Oversikt
          </NavLink>
          <NavLink to={`${base}/medlemmer`}>Medlemmer</NavLink>
          {canInvite && <NavLink to={`${base}/inviter`}>Inviter</NavLink>}
        </nav>
      )}
      <Outlet context={{ space, reload } satisfies SpaceContext} />
    </>
  );
}

function JoinVald({ space, reload }: SpaceContext) {
  const { refresh } = useSession();
  const { isBusy, error, run } = useAction();
  return (
    <main className="stack">
      <h1>{space.name}</h1>
      <p>
        {space.joinPolicy === "request"
          ? "En administrator må godta deg før du kan registrere fangster her."
          : "Bli med for å registrere fangster her."}
      </p>
      <ErrorText>{error}</ErrorText>
      {space.joinPolicy !== "invite" && (
        <button
          className="button"
          disabled={isBusy}
          onClick={() =>
            void run(async () => {
              await joinSpace(space.slug);
              await refresh();
              reload();
            })
          }
          type="button"
        >
          Bli med
        </button>
      )}
      <a href={`/s/${space.slug}`}>Se kartet</a>
    </main>
  );
}

export function SpaceHomePage() {
  const { space, reload } = useSpace();
  useTitle(space.name);
  const { refresh } = useSession();
  const navigate = useNavigate();

  async function leave() {
    await leaveSpace(space.slug);
    await refresh();
    void navigate("/app", { replace: true });
  }

  if (space.isWaiting) {
    return (
      <main className="stack">
        <h1>Du venter på svar</h1>
        <p>En administrator i {space.name} må godta deg først.</p>
        <ConfirmButton
          confirmLabel="Ja, trekk den"
          label="Trekk forespørselen"
          onConfirm={leave}
          question="Da må du be om å bli med på nytt."
        />
      </main>
    );
  }
  if (!space.role) return <JoinVald reload={reload} space={space} />;

  const oldPages = `/s/${space.slug}`;
  return (
    <main className="stack">
      <h1>Oversikt</h1>
      {space.type === "vald" ? (
        // These pages are not part of the new app yet, so they are plain links.
        <ul className="panel list">
          <li>
            <a className="listRow" href={oldPages}>
              Kart og fangster
            </a>
          </li>
          <li>
            <a className="listRow" href={`${oldPages}/submitFish`}>
              Registrer fangst
            </a>
          </li>
          {space.allowed.includes("catches.approve") && (
            <li>
              <a className="listRow" href={`${oldPages}/addFish`}>
                Godkjenn fangster
              </a>
            </li>
          )}
        </ul>
      ) : (
        <p className="panel">Kart og fangster for grupper er ikke klart ennå.</p>
      )}
      <ConfirmButton
        confirmLabel="Ja, forlat"
        label={`Forlat ${space.name}`}
        onConfirm={leave}
        question={
          space.joinPolicy === "invite"
            ? "Du mister tilgangen med en gang, og trenger en ny invitasjon for å komme tilbake."
            : "Du mister tilgangen med en gang."
        }
      />
    </main>
  );
}
