import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import type { Space } from "../../api/spaces";
import {
  Field,
  Form,
  LoadError,
  Loading,
  useLoad,
  useTitle,
} from "../../components/ui";
import { clearDraft } from "../catches/draft";
import { clearUnsent } from "../catches/unsent";
import { useUnsent } from "../catches/UnsentCatches";
import { clearLastSpace } from "../spaces/lastSpace";
import { DownloadData } from "./ProfilePage";
import { useSession, useUser } from "./session";

type Place = Pick<Space, "slug" | "name" | "type">;
type Preview = {
  needsLeader: Place[];
  emptyGroups: Place[];
  deletedCatches: number;
  keptCatches: number;
};

const countCatches = (count: number) =>
  count === 1 ? "1 fangst" : `${count} fangster`;

const listNames = (places: Place[]) =>
  new Intl.ListFormat("nb").format(places.map(({ name }) => name));

function Consequences({ preview }: { preview: Preview }) {
  const { emptyGroups, deletedCatches, keptCatches } = preview;
  const { items } = useUnsent();
  return (
    <ul>
      <li>Navnet, e-posten, passordet og medlemskapene dine blir slettet.</li>
      {deletedCatches > 0 && (
        <li>{countCatches(deletedCatches)} blir slettet, sammen med bildene.</li>
      )}
      {keptCatches > 0 && (
        <li>
          {countCatches(keptCatches)} som et vald har godkjent, blir stående i
          fangstlista der, uten navnet ditt, bildet og steder du har skjult.
        </li>
      )}
      {emptyGroups.length > 0 && (
        <li>
          {listNames(emptyGroups)} blir slettet, fordi ingen andre er med der.
        </li>
      )}
      {items.length > 0 && (
        <li>
          {countCatches(items.length)} på denne telefonen som ikke er sendt, blir
          slettet.
        </li>
      )}
    </ul>
  );
}

export function DeleteAccountPage() {
  useTitle("Slett kontoen");
  const user = useUser();
  const navigate = useNavigate();
  const [isSure, setIsSure] = useState(false);
  const { data, error, reload } = useLoad("deletion", (signal) =>
    api<Preview>("GET", "/me/deletion", undefined, signal),
  );

  async function deleteAccount({ password }: Record<string, string>) {
    await api("POST", "/me/delete", { password });
    clearDraft(user.id);
    clearUnsent(user.id);
    clearLastSpace();
    await navigate("/app/konto-slettet", { replace: true });
  }

  return (
    <main className="reading stack">
      <h1>Slett kontoen</h1>
      {error ? (
        <LoadError error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : data.needsLeader.length > 0 ? (
        <section className="panel notice stack">
          <h2>Noen må ta over først</h2>
          <p>
            Uten deg har ingen ansvaret for {listNames(data.needsLeader)}. Gi
            rollen din til noen andre der, og kom tilbake hit.
          </p>
          {data.needsLeader.map(({ slug, name }) => (
            <Link
              className="button secondary"
              key={slug}
              to={`/app/sted/${slug}/medlemmer`}
            >
              Medlemmer i {name}
            </Link>
          ))}
        </section>
      ) : (
        <>
          <section className="panel stack">
            <h2>Dette skjer</h2>
            <Consequences preview={data} />
            <p>Det kan ikke angres.</p>
          </section>
          <DownloadData />
          <section className="panel stack">
            <h2>Slett for godt</h2>
            <Form
              isDanger
              isReady={isSure}
              onSubmit={deleteAccount}
              submitLabel="Slett kontoen min"
            >
              <Field
                autoComplete="current-password"
                label="Passord"
                name="password"
                type="password"
              />
              <label className="checkRow">
                <input
                  checked={isSure}
                  onChange={(event) => setIsSure(event.target.checked)}
                  type="checkbox"
                />
                <span>Jeg vil slette kontoen for godt</span>
              </label>
            </Form>
          </section>
        </>
      )}
      <Link to="/app/meg">Tilbake uten å slette</Link>
    </main>
  );
}

export function AccountDeletedPage() {
  useTitle("Kontoen er slettet");
  const { setUser } = useSession();
  // Here and not before leaving the last page, which would open the login.
  useEffect(() => setUser(null), [setUser]);
  return (
    <main className="narrow stack">
      <h1>Kontoen er slettet</h1>
      <p role="status">Du er logget ut. Takk for at du var med.</p>
      <Link to="/app/personvern">Hva som er slettet, og hva som blir igjen</Link>
    </main>
  );
}
