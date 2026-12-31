import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  blockCatchOwner,
  blockMember,
  reportCatch,
  reportMember,
  reportSpace,
  type About,
  type ReportInput,
} from "../../api/safety";
import { getCatch } from "../../api/sharedCatches";
import { getMembers } from "../../api/spaces";
import {
  ConfirmButton,
  Form,
  LoadError,
  Loading,
  useLoad,
  useTitle,
} from "../../components/ui";
import { getMapPath } from "../catches/lastView";
import { getTitle } from "../catches/text";
import { useSpace } from "../spaces/SpacePages";
import { CATEGORIES, CATEGORY_NAMES, NEEDS_EXPLANATION } from "./text";

type Choice = { about: About; label: string };

function ReportForm({
  choices,
  onSend,
}: {
  choices: Choice[];
  onSend: (input: ReportInput) => Promise<void>;
}) {
  const [about, setAbout] = useState(choices[0].about);
  const [category, setCategory] = useState("");
  const [isSent, setIsSent] = useState(false);

  if (isSent) {
    return (
      <section className="panel stack" role="status">
        <h2>Takk, rapporten er sendt</h2>
        <p>
          Du ser den under <Link to="/app/trygghet">Trygghet</Link>, også når
          den er ferdig behandlet.
        </p>
      </section>
    );
  }
  return (
    <Form
      onSubmit={async ({ explanation }) => {
        await onSend({ about, category, explanation });
        setIsSent(true);
      }}
      submitLabel="Send rapporten"
    >
      {choices.length > 1 && (
        <fieldset className="stack">
          <legend>Hva vil du rapportere?</legend>
          {choices.map((choice) => (
            <label className="panel choice" key={choice.about}>
              <input
                checked={about === choice.about}
                name="about"
                onChange={() => {
                  setAbout(choice.about);
                  setCategory("");
                }}
                type="radio"
                value={choice.about}
              />
              <strong>{choice.label}</strong>
            </label>
          ))}
        </fieldset>
      )}
      <label className="field">
        Hva er galt?
        <select
          name="category"
          onChange={(event) => setCategory(event.target.value)}
          required
          value={category}
        >
          <option disabled value="">
            Velg
          </option>
          {CATEGORIES[about].map((value) => (
            <option key={value} value={value}>
              {CATEGORY_NAMES[value]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        {NEEDS_EXPLANATION.includes(category)
          ? "Forklar hva som er galt"
          : "Forklar mer, hvis du vil"}
        <textarea
          maxLength={1000}
          name="explanation"
          required={NEEDS_EXPLANATION.includes(category)}
          rows={4}
        />
      </label>
      <p>
        Navnet ditt vises ikke for noen, men det du skriver, blir lest av den
        som behandler rapporten. Er noen i fare, ring 112.
      </p>
    </Form>
  );
}

function Block({
  name,
  onBlock,
  extra,
}: {
  name: string;
  onBlock: () => Promise<void>;
  extra?: string;
}) {
  const [isBlocked, setIsBlocked] = useState(false);
  return (
    <section className="stack">
      <h2>Blokker</h2>
      {isBlocked ? (
        <p role="status">
          Blokkert. Du kan angre under <Link to="/app/trygghet">Trygghet</Link>.
        </p>
      ) : (
        <>
          <p>
            Dere ser ikke lenger hverandres fangster. Den du blokkerer, får ikke
            beskjed. De som styrer stedet, ser fortsatt alt. {extra}
          </p>
          <ConfirmButton
            confirmLabel="Ja, blokker"
            label={`Blokker ${name}`}
            onConfirm={async () => {
              await onBlock();
              setIsBlocked(true);
            }}
            question={`Vil du blokkere ${name}?`}
          />
        </>
      )}
    </section>
  );
}

export function ReportCatchPage() {
  useTitle("Rapporter eller blokker");
  const { id = "" } = useParams();
  const { data: item, error, reload } = useLoad(id, (signal) =>
    getCatch(id, signal),
  );
  if (error || !item) {
    return (
      <main className="stack">
        {error ? <LoadError error={error} onRetry={reload} /> : <Loading />}
      </main>
    );
  }
  const choices: Choice[] = [
    { about: "catch", label: "Fangsten" },
    ...(item.photo ? [{ about: "photo", label: "Bildet" } as const] : []),
    ...(item.can.block
      ? [{ about: "user", label: "Den som registrerte fangsten" } as const]
      : []),
  ];
  return (
    <main className="stack">
      {/* Not to the catch, which is out of reach after a block. */}
      <Link
        to={item.space ? getMapPath(item.space.slug, item.id) : "/app/fangster"}
      >
        Til {item.space?.name ?? "Mine fangster"}
      </Link>
      <h1>Rapporter</h1>
      <p>
        {getTitle(item)}
        {item.name && `, registrert med navnet ${item.name}`}
      </p>
      {item.can.report ? (
        <ReportForm
          choices={choices}
          onSend={(input) => reportCatch(item.id, input)}
        />
      ) : (
        <p>Dette er din egen fangst.</p>
      )}
      {item.can.block && (
        <Block
          extra={
            item.space?.type === "vald"
              ? "Er fangstene i valdet åpne for alle, kan de fortsatt ses uten å logge inn."
              : undefined
          }
          name="den som registrerte fangsten"
          onBlock={() => blockCatchOwner(item.id)}
        />
      )}
    </main>
  );
}

export function ReportMemberPage() {
  const { space } = useSpace();
  const { id } = useParams();
  useTitle("Rapporter eller blokker");
  const { data, error, reload } = useLoad(space.slug, (signal) =>
    getMembers(space.slug, signal),
  );
  const list = `/app/sted/${space.slug}/medlemmer`;
  const member = data?.find((one) => String(one.id) === id && !one.isMe);
  if (!member) {
    return (
      <main className="stack">
        {error ? (
          <LoadError error={error} onRetry={reload} />
        ) : data ? (
          <p>Fant ikke medlemmet.</p>
        ) : (
          <Loading />
        )}
        <Link to={list}>Tilbake til medlemmer</Link>
      </main>
    );
  }
  const name = member.name || "Uten navn";
  return (
    <main className="stack">
      <Link to={list}>Tilbake til medlemmer</Link>
      <h1>Rapporter {name}</h1>
      <ReportForm
        choices={[{ about: "user", label: name }]}
        onSend={(input) => reportMember(space.slug, member.id, input)}
      />
      <Block name={name} onBlock={() => blockMember(space.slug, member.id)} />
    </main>
  );
}

export function ReportSpacePage() {
  const { space } = useSpace();
  useTitle(`Klag på ${space.name}`);
  return (
    <main className="stack">
      <Link to={`/app/sted/${space.slug}/om`}>Tilbake</Link>
      <h1>Klag på hvordan {space.name} styres</h1>
      <p>
        Klagen går til dem som driver Der tok an. De som styrer {space.name}, får
        ikke se den.
      </p>
      <ReportForm
        choices={[{ about: "space", label: space.name }]}
        onSend={(input) => reportSpace(space.slug, input)}
      />
    </main>
  );
}
