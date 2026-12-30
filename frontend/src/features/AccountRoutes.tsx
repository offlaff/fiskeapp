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
import { ProfilePage } from "./account/ProfilePage";
import { SessionProvider, useSession } from "./account/session";
import { InvitationPage } from "./spaces/InvitationPage";
import { InvitePage, MemberPage, MembersPage } from "./spaces/MemberPages";
import { SpaceHomePage, SpaceLayout } from "./spaces/SpacePages";
import { CreateGroupPage, SpacesPage } from "./spaces/SpacesPage";
import "./app.css";

function RequireLogin() {
  const { user, error, refresh } = useSession();
  const location = useLocation();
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
  // A group's own pages belong under the first item too.
  const isInSpaces = !location.pathname.startsWith("/app/meg");
  return (
    <div className="shell">
      <nav aria-label="Hovedmeny" className="mainNav">
        <Link
          aria-current={isInSpaces ? "page" : undefined}
          className={isInSpaces ? "active" : undefined}
          to="/app"
        >
          <Icon name="groups" />
          Grupper og vald
        </Link>
        <NavLink to="/app/meg">
          <Icon name="me" />
          Meg
        </NavLink>
      </nav>
      <div className="content">
        <Outlet />
      </div>
    </div>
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
          <Route element={<InvitationPage />} path="invitasjon" />
          <Route element={<RequireLogin />}>
            <Route element={<SpacesPage />} index />
            <Route element={<CreateGroupPage />} path="ny-gruppe" />
            <Route element={<ProfilePage />} path="meg" />
            <Route element={<SpaceLayout />} path="sted/:slug">
              <Route element={<SpaceHomePage />} index />
              <Route element={<MembersPage />} path="medlemmer" />
              <Route element={<MemberPage />} path="medlemmer/:id" />
              <Route element={<InvitePage />} path="inviter" />
            </Route>
          </Route>
          <Route element={<NotFoundPage />} path="*" />
        </Routes>
      </div>
    </SessionProvider>
  );
}
