import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Link,
  Navigate,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
  useOutletContext,
  useParams,
} from "react-router-dom";
import { ApiError } from "../../api/client";
import {
  getSpace,
  leaveSpace,
  type SpaceDetails,
} from "../../api/spaces";
import { Icon } from "../../components/Icon";
import {
  ConfirmButton,
  LoadError,
  Loading,
  useLoad,
  useTitle,
} from "../../components/ui";
import { useSession, useUser } from "../account/session";
import { saveLastSpace } from "./lastSpace";
import { getRoleName, getTypeName } from "./text";

type SpaceContext = { space: SpaceDetails; reload: () => void };

export const useSpace = () => useOutletContext<SpaceContext>();

export function SpaceLayout() {
  const { slug = "" } = useParams();
  const slot = useOutletContext<HTMLElement | null>();
  const { data: space, error, reload } = useLoad(slug, (signal) =>
    getSpace(slug, signal),
  );

  // Catches may have been approved since the number was fetched.
  const { pathname } = useLocation();
  const isApproving = pathname.endsWith("/godkjenn");
  useEffect(() => {
    if (isApproving && space) reload();
  }, [isApproving]);

  const { id: userId } = useUser();
  const openSlug = space?.role ? space.slug : null;
  useEffect(() => {
    if (openSlug) saveLastSpace(userId, openSlug);
  }, [openSlug, userId]);

  // The menu is wider than a phone. Keeps the open page's name in view.
  const tabs = useRef<HTMLElement>(null);
  const isLoaded = Boolean(space);
  useEffect(() => {
    const active = tabs.current?.querySelector<HTMLElement>(".active");
    if (tabs.current && active) {
      const { offsetWidth } = tabs.current;
      tabs.current.scrollLeft =
        active.offsetLeft -
        tabs.current.offsetLeft -
        (offsetWidth - active.offsetWidth) / 2;
    }
  }, [isLoaded, pathname, slot]);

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
  // People join a vald from the sign, and a group by invitation.
  const hasSign = space.type === "vald" && space.joinPolicy !== "invite";
  const spaceBar = (
    <div className="spaceBar">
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
      {space.role && (
        <nav aria-label={space.name} className="tabs" ref={tabs}>
          <NavLink end to={base}>
            Fangster
          </NavLink>
          <NavLink to={`${base}/sesonger`}>Sesonger</NavLink>
          {space.needsApproval && space.allowed.includes("catches.approve") && (
            <NavLink to={`${base}/godkjenn`}>
              Godkjenn{space.waitingCount ? ` (${space.waitingCount})` : ""}
            </NavLink>
          )}
          {space.allowed.includes("members.view") && (
            <NavLink to={`${base}/medlemmer`}>Medlemmer</NavLink>
          )}
          {hasSign
            ? space.allowed.includes("members.manage") && (
                <NavLink to={`${base}/skilt`}>QR-kode</NavLink>
              )
            : space.allowed.includes("invitations.manage") && (
                <NavLink to={`${base}/inviter`}>Inviter</NavLink>
              )}
          {space.allowed.includes("settings.manage") && (
            <NavLink to={`${base}/innstillinger`}>Innstillinger</NavLink>
          )}
          <NavLink to={`${base}/om`}>Om</NavLink>
        </nav>
      )}
    </div>
  );
  return (
    <>
      {slot && createPortal(spaceBar, slot)}
      <Outlet
        context={{ space, reload } satisfies SpaceContext}
        key={space.slug}
      />
    </>
  );
}

function useLeave({ space }: SpaceContext) {
  const { refresh } = useSession();
  const navigate = useNavigate();
  return async () => {
    await leaveSpace(space.slug);
    await refresh();
    void navigate("/app", { replace: true });
  };
}

export function SpaceHomePage({ catches }: { catches: ReactNode }) {
  const context = useSpace();
  const { space } = context;
  useTitle(space.name);
  const leave = useLeave(context);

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
  return space.role ? (
    catches
  ) : (
    <Navigate replace to={`/app/vald/${space.slug}`} />
  );
}

export function Rules({ space }: { space: SpaceDetails }) {
  return space.rules ? (
    <section className="panel stack">
      <h2>Fiskeregler</h2>
      <p className="rules">{space.rules}</p>
    </section>
  ) : null;
}

export function AboutPage() {
  const context = useSpace();
  const { space } = context;
  useTitle(`Om ${space.name}`);
  const leave = useLeave(context);
  const isVald = space.type === "vald";
  return (
    <main className="stack">
      <h1>Om {space.name}</h1>
      <Rules space={space} />
      <ul className="panel list">
        <li className="padded">
          {space.publicCatches
            ? "Godkjente fangster er åpne for alle, også uten konto."
            : "Bare medlemmer ser fangstene."}
        </li>
        <li className="padded">
          {space.needsApproval
            ? "Nye og endrede fangster må godkjennes før andre ser dem."
            : "Nye fangster vises for medlemmene med en gang."}
        </li>
        <li className="padded">
          {isVald
            ? "Et skjult sted ses av den som registrerte fangsten og de som godkjenner."
            : "Et skjult sted ses bare av den som registrerte fangsten."}
        </li>
      </ul>
      {isVald && <a href={`/s/${space.slug}`}>Åpne den gamle siden</a>}
      <Link to={`/app/sted/${space.slug}/klage`}>
        Klag på hvordan {space.name} styres
      </Link>
      {space.role && (
        <ConfirmButton
          confirmLabel="Ja, forlat"
          label={`Forlat ${space.name}`}
          onConfirm={leave}
          question={`Du mister tilgangen med en gang${
            space.joinPolicy === "invite"
              ? ", og trenger en ny invitasjon for å komme tilbake"
              : ""
          }. ${
            isVald
              ? "Godkjente fangster blir stående i valdet."
              : "Fangstene dine forsvinner fra gruppa."
          } Du har dem fortsatt under Mine fangster.`}
        />
      )}
    </main>
  );
}
