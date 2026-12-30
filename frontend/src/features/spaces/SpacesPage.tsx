import { Link, useNavigate } from "react-router-dom";
import { createGroup, type Space } from "../../api/spaces";
import { Field, Form, useTitle } from "../../components/ui";
import { VerifyNotice } from "../account/ProfilePage";
import { useSession, useUser } from "../account/session";
import { getRoleName } from "./text";

function SpaceList({ title, spaces }: { title: string; spaces: Space[] }) {
  if (spaces.length === 0) return null;
  return (
    <section className="stack">
      <h2>{title}</h2>
      <ul className="panel list">
        {spaces.map((space) => (
          <li key={space.slug}>
            <Link className="listRow" to={`/app/sted/${space.slug}`}>
              <strong>{space.name}</strong>
              <span className="tag">
                {space.role ? getRoleName(space.role, space.type) : "Venter"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SpacesPage() {
  useTitle("Mine grupper og vald");
  const { spaces, emailVerified } = useUser();
  return (
    <main className="stack">
      <h1>Mine grupper og vald</h1>
      <VerifyNotice />
      {spaces.length === 0 && (
        <p>
          Du er ikke med noe sted ennå. Skann QR-koden ved et vald, åpne en
          invitasjon du har fått, eller lag en gruppe.
        </p>
      )}
      <SpaceList
        spaces={spaces.filter((space) => space.type === "group")}
        title="Grupper"
      />
      <SpaceList
        spaces={spaces.filter((space) => space.type === "vald")}
        title="Vald"
      />
      {emailVerified && (
        <Link className="button" to="/app/ny-gruppe">
          Lag ny gruppe
        </Link>
      )}
    </main>
  );
}

export function CreateGroupPage() {
  useTitle("Ny gruppe");
  const { refresh } = useSession();
  const navigate = useNavigate();
  return (
    <main className="stack">
      <h1>Ny gruppe</h1>
      <p>Bare medlemmer kan se gruppa. Andre blir med når du inviterer dem.</p>
      <Form
        onSubmit={async ({ name }) => {
          const space = await createGroup(name);
          await refresh();
          void navigate(`/app/sted/${space.slug}`, { replace: true });
        }}
        submitLabel="Lag gruppa"
      >
        <Field label="Navn på gruppa" maxLength={60} minLength={2} name="name" />
      </Form>
    </main>
  );
}
