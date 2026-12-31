import { useState, type FormEvent } from "react";
import { getCatches, getSpecies } from "../../api/sharedCatches";
import {
  updateSettings,
  type Area,
  type SpaceDetails,
} from "../../api/spaces";
import { useUnsavedChanges } from "../../components/UnsavedChanges";
import {
  ErrorText,
  Field,
  LoadError,
  Loading,
  useAction,
  useLoad,
  useTitle,
} from "../../components/ui";
import { useSession } from "../account/session";
import { AreaMap } from "../catches/maps";
import { useSpace } from "./SpacePages";

const isSame = (a: string, b: string) =>
  a.toLocaleLowerCase("nb") === b.toLocaleLowerCase("nb");

function SpeciesField({
  names,
  chosen,
  onChange,
}: {
  names: string[];
  chosen: string[];
  onChange: (names: string[], chosen: string[]) => void;
}) {
  const [added, setAdded] = useState("");

  function add() {
    const text = added.trim();
    if (!text) return;
    const known = names.find((name) => isSame(name, text));
    const name = known ?? text[0].toLocaleUpperCase("nb") + text.slice(1);
    onChange(known ? names : [...names, name], [
      ...chosen.filter((other) => other !== name),
      name,
    ]);
    setAdded("");
  }

  return (
    <fieldset className="stack">
      <legend>Arter som kan registreres</legend>
      <div className="panel list">
        {names.map((name) => (
          <label className="checkRow" key={name}>
            <input
              checked={chosen.includes(name)}
              onChange={(event) =>
                onChange(
                  names,
                  event.target.checked
                    ? [...chosen, name]
                    : chosen.filter((other) => other !== name),
                )
              }
              type="checkbox"
            />
            {name}
          </label>
        ))}
      </div>
      <div className="addRow">
        <Field
          label="Legg til en art"
          maxLength={40}
          onChange={(event) => setAdded(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault(); // Enter would save the whole form.
            add();
          }}
          required={false}
          value={added}
        />
        <button className="button secondary" onClick={add} type="button">
          Legg til
        </button>
      </div>
      <small>
        Fangster som er registrert med en art du tar bort, blir ikke endret.
      </small>
    </fieldset>
  );
}

type StartValues = Awaited<ReturnType<typeof loadStart>>;

// The map starts at the catches when the vald has no area yet.
async function loadStart(space: SpaceDetails, signal: AbortSignal) {
  const [common, list] = await Promise.all([
    getSpecies(signal),
    space.area ? null : getCatches(space.slug, "", signal),
  ]);
  return {
    common: common.map(({ name }) => name),
    positions: list?.catches.flatMap((item) => item.position ?? []) ?? [],
  };
}

function SettingsForm({ start }: { start: StartValues }) {
  const { space, reload } = useSpace();
  const { refresh } = useSession();
  const { isBusy, error, run } = useAction();
  const [isSaved, setIsSaved] = useState(false);
  const [name, setName] = useState(space.name);
  const [rules, setRules] = useState(space.rules ?? "");
  const [area, setArea] = useState<Area | null>(space.area);
  const [species, setSpecies] = useState(() => {
    const chosen = space.species.map((item) => item.name);
    return { names: [...new Set([...start.common, ...chosen])], chosen };
  });

  const values = { name, rules, area, species: species.chosen };
  const current = JSON.stringify(values);
  const [saved, setSaved] = useState(current);
  const { unsavedDialog } = useUnsavedChanges(current !== saved);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setIsSaved(false);
    void run(async () => {
      await updateSettings(space.slug, values);
      setSaved(current);
      setIsSaved(true);
      reload();
      await refresh();
    });
  }

  return (
    <form
      className="stack settings"
      onChange={() => setIsSaved(false)}
      onSubmit={handleSubmit}
    >
      {unsavedDialog}
      <Field
        hint="Adressen i QR-koden blir den samme, så skilt som henger oppe virker fortsatt."
        label="Navn på valdet"
        maxLength={60}
        minLength={2}
        onChange={(event) => setName(event.target.value)}
        value={name}
      />
      <div className="field">
        <label htmlFor="rules">Fiskeregler</label>
        <textarea
          aria-describedby="rules-hint"
          id="rules"
          maxLength={5000}
          onChange={(event) => setRules(event.target.value)}
          rows={6}
          value={rules}
        />
        <small id="rules-hint">
          For eksempel kvote, fisketider og lovlig redskap. Alle kan lese dem,
          også før de blir med.
        </small>
      </div>
      <SpeciesField
        chosen={species.chosen}
        names={species.names}
        onChange={(names, chosen) => {
          setIsSaved(false);
          setSpecies({ names, chosen });
        }}
      />
      <section aria-labelledby="areaTitle" className="stack">
        <h2 id="areaTitle">Kartområde</h2>
        <p>
          Kartet åpner her, og kan ikke flyttes langt utenfor. Flytt og zoom til
          hele valdet er med, og trykk på knappen.
        </p>
        <AreaMap
          area={area}
          onChange={(next) => {
            setIsSaved(false);
            setArea(next);
          }}
          positions={start.positions}
        />
        {!area && (
          <p>Uten et valgt område tilpasses kartet til fangstene.</p>
        )}
      </section>
      <ErrorText>{error}</ErrorText>
      {isSaved && <p role="status">Innstillingene er lagret.</p>}
      <button className="button" disabled={isBusy} type="submit">
        {isBusy ? "Lagrer…" : "Lagre innstillingene"}
      </button>
    </form>
  );
}

export function SettingsPage() {
  const { space } = useSpace();
  useTitle(`Innstillinger for ${space.name}`);
  const isAllowed = space.allowed.includes("settings.manage");
  const { data, error, reload } = useLoad(space.slug, async (signal) =>
    isAllowed ? loadStart(space, signal) : null,
  );
  return (
    <main className="stack">
      <h1>Innstillinger</h1>
      {error ? (
        <LoadError error={error} onRetry={reload} />
      ) : !isAllowed ? (
        <ErrorText>Bare administratorer i et vald kan endre dette.</ErrorText>
      ) : !data ? (
        <Loading />
      ) : (
        <SettingsForm key={space.slug} start={data} />
      )}
    </main>
  );
}
