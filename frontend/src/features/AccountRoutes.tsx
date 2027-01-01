import { useState } from "react";
import {
  Link,
  Navigate,
  NavLink,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import "@fontsource-variable/schibsted-grotesk";
import { Icon } from "../components/Icon";
import { LoadError, Loading, useTitle } from "../components/ui";
import {
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
  VerifyEmailPage,
} from "./account/LoginPages";
import {
  EditCatchPage,
  NewCatchPage,
} from "./catches/CatchFormPages";
import {
  OwnCatchesPage,
  SpaceCatchesPage,
  WaitingPage,
} from "./catches/CatchListPages";
import { CatchPage } from "./catches/CatchPage";
import { UnsentNotice, UnsentProvider } from "./catches/UnsentCatches";
import {
  AccountDeletedPage,
  DeleteAccountPage,
} from "./account/DeleteAccountPage";
import { PrivacyPage } from "./account/PrivacyPage";
import { ProfilePage } from "./account/ProfilePage";
import { SessionProvider, useSession } from "./account/session";
import { CasesPage } from "./safety/CasesPage";
import {
  ReportCatchPage,
  ReportMemberPage,
  ReportSpacePage,
} from "./safety/ReportPages";
import { SafetyPage } from "./safety/SafetyPage";
import { EmptyDayPage, GuestCatchPage } from "./spaces/GuestPages";
import { InvitationPage } from "./spaces/InvitationPage";
import { InvitePage, MemberPage, MembersPage } from "./spaces/MemberPages";
import { SeasonsPage } from "./spaces/SeasonsPage";
import { SettingsPage } from "./spaces/SettingsPage";
import { SignPage } from "./spaces/SignPage";
import { AboutPage, SpaceHomePage, SpaceLayout } from "./spaces/SpacePages";
import { CreateGroupPage, SpacesPage } from "./spaces/SpacesPage";
import { ValdPage } from "./spaces/ValdPage";
import "./app.css";
import "./catches/catches.css";

function RequireLogin() {
  const { user, error, refresh } = useSession();
  const location = useLocation();
  // Where an open group or vald puts its name and its own menu.
  const [spaceSlot, setSpaceSlot] = useState<HTMLElement | null>(null);
  if (user === undefined) {
    return (
      <main className="narrow">
        {error ? (
          <LoadError error={error} onRetry={() => void refresh()} />
        ) : (
          <Loading />
        )}
      </main>
    );
  }
  if (!user) {
    return <Navigate replace state={{ from: location }} to="/app/logg-inn" />;
  }
  const { returnedCount, openCaseCount = 0 } = user;
  // A group's own pages belong under the first item too.
  const isInSpaces = /^\/app(\/(sted|ny-gruppe).*)?\/?$/.test(location.pathname);
  const slug = location.pathname.match(/^\/app\/sted\/([^/]+)/)?.[1];
  return (
    <UnsentProvider key={user.id}>
      <div className="shell">
        <header className="topBar">
          <div className="spaceSlot" ref={setSpaceSlot} />
          <nav aria-label="Hovedmeny" className="mainNav">
            <Link
              aria-current={isInSpaces ? "page" : undefined}
              className={isInSpaces ? "active" : undefined}
              to="/app"
            >
              <Icon name="groups" />
              Grupper og vald
            </Link>
            <NavLink
              className={({ isActive }) => (isActive ? "active" : "primary")}
              to={slug ? `/app/ny-fangst?sted=${slug}` : "/app/ny-fangst"}
            >
              <Icon name="plus" />
              Registrer
            </NavLink>
            <NavLink to="/app/fangster">
              <Icon name="fish" />
              <span>
                Mine fangster
                {returnedCount > 0 && (
                  <span className="badge">
                    {returnedCount}
                    <span className="visuallyHidden"> må rettes</span>
                  </span>
                )}
              </span>
            </NavLink>
            <NavLink to="/app/meg">
              <Icon name="me" />
              <span>
                Meg
                {openCaseCount > 0 && (
                  <span className="badge">
                    {openCaseCount}
                    <span className="visuallyHidden"> rapporter venter</span>
                  </span>
                )}
              </span>
            </NavLink>
          </nav>
        </header>
        <div className="content">
          <UnsentNotice />
          <Outlet context={spaceSlot} />
        </div>
      </div>
    </UnsentProvider>
  );
}

function NotFoundPage() {
  useTitle("Fant ikke siden");
  return (
    <main className="narrow stack">
      <h1>Fant ikke siden</h1>
      <Link to="/app">Mine grupper og vald</Link>
    </main>
  );
}

export function AccountRoutes() {
  return (
    <SessionProvider>
      <div className="app">
        <Routes>
          <Route element={<LoginPage />} path="logg-inn" />
          <Route element={<RegisterPage />} path="registrer" />
          <Route element={<ForgotPasswordPage />} path="glemt-passord" />
          <Route element={<ResetPasswordPage />} path="nytt-passord" />
          <Route element={<VerifyEmailPage />} path="bekreft" />
          <Route element={<PrivacyPage />} path="personvern" />
          <Route element={<AccountDeletedPage />} path="konto-slettet" />
          <Route element={<InvitationPage />} path="invitasjon" />
          <Route element={<ValdPage />} path="vald/:slug" />
          <Route element={<GuestCatchPage />} path="vald/:slug/fangst" />
          <Route element={<EmptyDayPage />} path="vald/:slug/ingen-fangst" />
          <Route element={<RequireLogin />}>
            <Route element={<SpacesPage />} index />
            <Route element={<CreateGroupPage />} path="ny-gruppe" />
            <Route element={<ProfilePage />} path="meg" />
            <Route element={<DeleteAccountPage />} path="slett-konto" />
            <Route element={<NewCatchPage />} path="ny-fangst" />
            <Route element={<OwnCatchesPage />} path="fangster" />
            <Route element={<CatchPage />} path="fangst/:id" />
            <Route element={<EditCatchPage />} path="fangst/:id/rediger" />
            <Route element={<ReportCatchPage />} path="fangst/:id/rapporter" />
            <Route element={<SafetyPage />} path="trygghet" />
            <Route element={<CasesPage />} path="saker" />
            <Route element={<SpaceLayout />} path="sted/:slug">
              <Route
                element={<SpaceHomePage catches={<SpaceCatchesPage />} />}
                index
              />
              <Route element={<WaitingPage />} path="godkjenn" />
              <Route element={<SeasonsPage />} path="sesonger" />
              <Route element={<SettingsPage />} path="innstillinger" />
              <Route element={<AboutPage />} path="om" />
              <Route element={<MembersPage />} path="medlemmer" />
              <Route element={<MemberPage />} path="medlemmer/:id" />
              <Route
                element={<ReportMemberPage />}
                path="medlemmer/:id/rapporter"
              />
              <Route element={<ReportSpacePage />} path="klage" />
              <Route element={<InvitePage />} path="inviter" />
              <Route element={<SignPage />} path="skilt" />
            </Route>
          </Route>
          <Route element={<NotFoundPage />} path="*" />
        </Routes>
      </div>
    </SessionProvider>
  );
}
