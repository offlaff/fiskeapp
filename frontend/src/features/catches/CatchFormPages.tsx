import { useMemo, useRef, useState, type FormEvent } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { ApiError, getMessage } from "../../api/client";
import {
  createCatch,
  getCatch,
  getCatches,
  getSpecies,
  updateCatch,
  type SharedCatch,
  type Species,
} from "../../api/sharedCatches";
import { getSpace, type SpaceDetails } from "../../api/spaces";
import { Icon } from "../../components/Icon";
import {
  ErrorText,
  Field,
  LoadError,
  Loading,
  useLoad,
  useTitle,
} from "../../components/ui";
import { useSession, useUser } from "../account/session";
import {
  clearDraft,
  createSubmissionId,
  loadDraft,
  saveDraft,
  type CatchFields,
} from "./draft";
import { getAreaBounds, getStartBounds, PickerMap } from "./maps";
import { shrinkPhoto, toBlob } from "./photo";
import { BAIT_NAMES, getToday, toField } from "./text";

const LOCATION_TIMEOUT = 20000;

type Change = (values: Partial<CatchFields>) => void;

function getEmptyFields(slug: string, name: string): CatchFields {
  return {
    slug,
    name,
    speciesId: "",
    weight: "",
    length: "",
    date: getToday(),
    bait: "",
    baitInfo: "",
    released: "",
    location: "exact",
    latitude: null,
    longitude: null,
    photo: null,
    submissionId: createSubmissionId(),
  };
}

async function toForm(fields: CatchFields) {
  const { slug: _slug, photo, latitude, longitude, ...texts } = fields;
  const form = new FormData();
  for (const [name, value] of Object.entries(texts)) form.append(name, value);
  form.append("latitude", latitude === null ? "" : latitude.toFixed(7));
  form.append("longitude", longitude === null ? "" : longitude.toFixed(7));
  if (photo) form.append("image", await toBlob(photo), "photo.jpg");
  return form;
}

function PhotoField({
  photo,
  onChange,
}: {
  photo: string | null;
  onChange: (photo: string | null) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function choose(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      onChange(await shrinkPhoto(file));
    } catch {
      setError("Bildet kan ikke leses. Velg et JPG- eller PNG-bilde.");
    }
  }

  return (
    <div className="stack">
      <input
        accept="image/jpeg,image/png"
        aria-label="Bilde"
        className="visuallyHidden"
        onChange={(event) => {
          void choose(event.target.files?.[0]);
          event.target.value = ""; // So the same photo can be chosen again.
        }}
        ref={input}
        tabIndex={-1}
        type="file"
      />
      {photo && <img alt="Bildet du har valgt" className="catchPhoto" src={photo} />}
      <div className={photo ? "buttons" : "stack"}>
        <button
          className="button secondary withIcon"
          onClick={() => input.current?.click()}
          type="button"
        >
          <Icon name="camera" />
          {photo ? "Bytt bilde" : "Legg til bilde"}
        </button>
        {photo && (
          <button
            className="button danger"
            onClick={() => onChange(null)}
            type="button"
          >
            Fjern bildet
          </button>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

function getLocationError(error: GeolocationPositionError) {
  if (error.code === error.PERMISSION_DENIED) {
    return "Du har ikke gitt nettsiden lov til å se hvor du er. Trykk på kartet i stedet.";
  }
  return "Fant ikke ut hvor du er. Trykk på kartet i stedet.";
}

function PositionField({
  fields,
  space,
  onChange,
}: {
  fields: CatchFields;
  space?: SpaceDetails;
  onChange: Change;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  // Goes up when the person picks a place, so a slow answer from the phone
  // never moves it.
  const picks = useRef(0);
  const { data: nearby, error } = useLoad(`near ${fields.slug}`, async (signal) =>
    space && !space.area ? getCatches(space.slug, "", signal) : null,
  );
  const area = space?.area ?? null;
  const bounds = useMemo(() => {
    const own =
      fields.latitude !== null && fields.longitude !== null
        ? [{ latitude: fields.latitude, longitude: fields.longitude }]
        : [];
    const others = nearby?.catches.flatMap((item) => item.position ?? []) ?? [];
    return getStartBounds(area, own.length > 0 ? own : others);
    // Only where the map starts. It must not move at every tap.
  }, [area, nearby]);
  const position =
    fields.latitude !== null && fields.longitude !== null
      ? { latitude: fields.latitude, longitude: fields.longitude }
      : null;

  function pick(latitude: number, longitude: number) {
    picks.current++;
    setMessage(null);
    onChange({ latitude, longitude });
  }

  function locate() {
    if (!("geolocation" in navigator)) {
      setMessage("Nettleseren kan ikke finne ut hvor du er. Trykk på kartet.");
      return;
    }
    const pickBefore = picks.current;
    setIsLocating(true);
    setMessage(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setIsLocating(false);
        if (picks.current !== pickBefore) return;
        if (
          area &&
          !getAreaBounds(area)
            .pad(0.5)
            .contains([coords.latitude, coords.longitude])
        ) {
          setMessage(
            `Du er utenfor området til ${space?.name}. Trykk på kartet der fisken ble tatt.`,
          );
          return;
        }
        pick(coords.latitude, coords.longitude);
        setMessage(
          `Stedet er funnet med omtrent ${Math.ceil(coords.accuracy)} meters nøyaktighet. Flytt nåla om det ikke stemmer.`,
        );
      },
      (failure) => {
        setIsLocating(false);
        if (picks.current === pickBefore) setMessage(getLocationError(failure));
      },
      { enableHighAccuracy: true, timeout: LOCATION_TIMEOUT },
    );
  }

  const isReady = Boolean(space) && (nearby !== undefined || Boolean(error));
  return (
    <div className="stack">
      <p>Trykk på kartet der fisken ble tatt, eller la det stå åpent.</p>
      {isReady ? (
        <PickerMap
          area={area}
          bounds={bounds}
          key={fields.slug}
          onPick={({ latitude, longitude }) => pick(latitude, longitude)}
          position={position}
        />
      ) : (
        <div className="mapBox" />
      )}
      {message && <p role="status">{message}</p>}
      <div className={position ? "buttons" : "stack"}>
        <button
          className="button secondary withIcon"
          disabled={isLocating}
          onClick={locate}
          type="button"
        >
          <Icon name="target" />
          {isLocating ? "Finner stedet…" : "Bruk der jeg er nå"}
        </button>
        {position && (
          <button
            className="button danger"
            onClick={() => {
              picks.current++;
              setMessage(null);
              onChange({ latitude: null, longitude: null });
            }}
            type="button"
          >
            Fjern stedet
          </button>
        )}
      </div>
    </div>
  );
}

function getExactHint(space?: SpaceDetails) {
  if (space?.type === "group") return "Medlemmene ser det nøyaktige stedet.";
  return space?.publicCatches
    ? "Alle ser det nøyaktige stedet når fangsten er godkjent."
    : "Medlemmene ser det nøyaktige stedet når fangsten er godkjent.";
}

function LocationChoice({
  fields,
  space,
  onChange,
}: {
  fields: CatchFields;
  space?: SpaceDetails;
  onChange: Change;
}) {
  const choices = [
    ["exact", "Vis stedet på kartet", getExactHint(space)],
    [
      "hidden",
      "Skjul stedet",
      space?.type === "vald"
        ? "Bare du og de som godkjenner, ser hvor."
        : "Bare du ser hvor den ble tatt.",
    ],
  ] as const;
  return (
    <fieldset className="stack">
      <legend>Hvem ser stedet?</legend>
      {choices.map(([value, title, hint]) => (
        <label className="panel choice" key={value}>
          <input
            checked={fields.location === value}
            name="location"
            onChange={() => onChange({ location: value })}
            type="radio"
          />
          <span>
            <strong>{title}</strong>
            <small>{hint}</small>
          </span>
        </label>
      ))}
      {fields.location === "hidden" && fields.photo && (
        <p>Bildet blir vist. Se etter kjennetegn som kan avsløre stedet.</p>
      )}
    </fieldset>
  );
}

// Says who will see the catch, before it is saved.
function Audience({ space }: { space: SpaceDetails }) {
  let who = "Medlemmene";
  if (space.type === "group" && space.memberCount) {
    who =
      space.memberCount === 1
        ? `Bare du er med i ${space.name}. Nye medlemmer`
        : `De ${space.memberCount} medlemmene i ${space.name}`;
  } else if (space.publicCatches) {
    who = "Alle, også uten konto,";
  }
  return (
    <p className="withIcon audience">
      <Icon name="eye" />
      <span>
        <strong>{who}</strong> ser fangsten
        {space.needsApproval
          ? ` når ${space.name} har godkjent den.`
          : " med en gang."}
      </span>
    </p>
  );
}

function FishFields({
  fields,
  species,
  onChange,
}: {
  fields: CatchFields;
  species: Species[];
  onChange: Change;
}) {
  const text = (name: "name" | "weight" | "length" | "date" | "baitInfo") => ({
    name,
    onChange: (event: { target: { value: string } }) =>
      onChange({ [name]: event.target.value }),
    value: fields[name],
  });
  return (
    <>
      <div className="field">
        <label htmlFor="speciesId">Art</label>
        <select
          id="speciesId"
          onChange={(event) => onChange({ speciesId: event.target.value })}
          required
          value={fields.speciesId}
        >
          <option value="">Velg art</option>
          {species.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <div className="pair">
        <Field
          {...text("weight")}
          inputMode="decimal"
          label="Vekt (kg)"
          required={!fields.length}
        />
        <Field
          {...text("length")}
          inputMode="decimal"
          label="Lengde (cm)"
          required={!fields.weight}
        />
      </div>
      <div className="pair">
        <Field {...text("date")} label="Dato" max={getToday()} type="date" />
        <div className="field">
          <label htmlFor="released">Sluppet ut?</label>
          <select
            id="released"
            onChange={(event) => onChange({ released: event.target.value })}
            value={fields.released}
          >
            <option value="">Ikke oppgitt</option>
            <option value="true">Ja</option>
            <option value="false">Nei</option>
          </select>
        </div>
      </div>
      <div className="pair">
        <div className="field">
          <label htmlFor="bait">Agn</label>
          <select
            id="bait"
            onChange={(event) => onChange({ bait: event.target.value })}
            value={fields.bait}
          >
            <option value="">Annet</option>
            {Object.entries(BAIT_NAMES).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <Field
          {...text("baitInfo")}
          label="Mer om agnet"
          maxLength={200}
          required={false}
        />
      </div>
      <Field {...text("name")} label="Fisker" maxLength={100} />
    </>
  );
}

export function NewCatchPage() {
  useTitle("Registrer fangst");
  const user = useUser();
  const { setUser } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const places = user.spaces.filter((space) =>
    space.allowed.includes("catches.submit"),
  );

  const getStart = () => {
    const wanted = params.get("sted");
    const slug = places.find((space) => space.slug === wanted)?.slug;
    return getEmptyFields(
      slug ?? (places.length === 1 ? places[0].slug : ""),
      user.name ?? "",
    );
  };
  const [draft] = useState(() => {
    const saved = loadDraft(user.id);
    const isMember = places.some((space) => space.slug === saved?.slug);
    return saved && { ...saved, slug: isMember ? saved.slug : "" };
  });
  const [isRestored, setIsRestored] = useState(Boolean(draft));
  const [fields, setFields] = useState(() => draft ?? getStart());
  const [kept, setKept] = useState("all");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data: space, ...loading } = useLoad(fields.slug, async (signal) =>
    fields.slug ? getSpace(fields.slug, signal) : undefined,
  );

  function change(values: Partial<CatchFields>) {
    setFields((current) => {
      const next = { ...current, ...values };
      setKept(saveDraft(user.id, next));
      return next;
    });
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      const saved = await createCatch(fields.slug, await toForm(fields));
      clearDraft();
      await navigate(`/app/fangst/${saved.id}`, { replace: true });
    } catch (caught) {
      // The form is still on the phone, and is shown again after the login.
      if (caught instanceof ApiError && caught.status === 401) setUser(null);
      setError(getMessage(caught));
      setIsBusy(false);
    }
  }

  if (places.length === 0) {
    return (
      <main className="stack">
        <h1>Registrer fangst</h1>
        <p>Du må være med i en gruppe eller et vald for å registrere fangster.</p>
        <Link className="button" to="/app">
          Mine grupper og vald
        </Link>
      </main>
    );
  }
  return (
    <main>
      <form className="stack" onSubmit={(event) => void handleSubmit(event)}>
        <h1>Registrer fangst</h1>
        {isRestored && (
          <section className="panel notice stack">
            <p>Du har en fangst som ikke er sendt. Den er hentet fram igjen.</p>
            <button
              className="button secondary"
              onClick={() => {
                clearDraft();
                setFields(getStart());
                setIsRestored(false);
                setError(null);
              }}
              type="button"
            >
              Slett den og start på nytt
            </button>
          </section>
        )}
        <div className="field">
          <label htmlFor="slug">Registreres i</label>
          <select
            id="slug"
            onChange={(event) => change({ slug: event.target.value })}
            required
            value={fields.slug}
          >
            <option value="">Velg gruppe eller vald</option>
            {places.map((place) => (
              <option key={place.slug} value={place.slug}>
                {place.name} ({place.type === "vald" ? "vald" : "gruppe"})
              </option>
            ))}
          </select>
        </div>
        <PhotoField
          onChange={(photo) => change({ photo })}
          photo={fields.photo}
        />
        {loading.error !== undefined && (
          <LoadError error={loading.error} onRetry={loading.reload} />
        )}
        <FishFields
          fields={fields}
          onChange={change}
          species={space?.species ?? []}
        />
        <h2>Hvor den ble tatt</h2>
        <PositionField fields={fields} onChange={change} space={space} />
        {fields.latitude !== null && (
          <LocationChoice fields={fields} onChange={change} space={space} />
        )}
        {space && <Audience space={space} />}
        {error && (
          <div role="alert">
            <p className="errorText">{error}</p>
            {kept !== "nothing" && (
              <p>
                {kept === "all"
                  ? "Fangsten er tatt vare på på telefonen til den er sendt."
                  : "Fangsten er tatt vare på på telefonen, men ikke bildet. Behold siden åpen, eller legg det til igjen senere."}
              </p>
            )}
          </div>
        )}
        <button className="button" disabled={isBusy} type="submit">
          {isBusy
            ? "Sender…"
            : space?.needsApproval
              ? "Send til godkjenning"
              : `Lagre${space ? ` i ${space.name}` : ""}`}
        </button>
      </form>
    </main>
  );
}

function getFields(item: SharedCatch): CatchFields {
  return {
    slug: item.space?.slug ?? "",
    name: item.name,
    speciesId: String(item.speciesId ?? ""),
    weight: toField(item.weight),
    length: toField(item.length),
    date: item.date,
    bait: item.bait ?? "",
    baitInfo: item.baitInfo ?? "",
    released: item.released === null ? "" : String(item.released),
    location: item.location === "hidden" ? "hidden" : "exact",
    latitude: item.position?.latitude ?? null,
    longitude: item.position?.longitude ?? null,
    photo: null,
    submissionId: "",
  };
}

function EditForm({
  item,
  species,
  space,
}: {
  item: SharedCatch;
  species: Species[];
  space?: SpaceDetails;
}) {
  const navigate = useNavigate();
  const [fields, setFields] = useState(() => getFields(item));
  const [keepsPhoto, setKeepsPhoto] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const photo = fields.photo ?? (keepsPhoto ? item.photo : null);
  const change: Change = (values) =>
    setFields((current) => ({ ...current, ...values }));

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      const form = await toForm(fields);
      form.append("revision", String(item.revision ?? ""));
      if (!photo) form.append("removePhoto", "true");
      await updateCatch(item.id, form);
      await navigate(`/app/fangst/${item.id}`, { replace: true });
    } catch (caught) {
      setError(getMessage(caught));
      setIsBusy(false);
    }
  }

  const goesToApproval =
    item.isMine &&
    space?.needsApproval &&
    !(space.allowed.includes("catches.approve") && item.status === "approved");
  return (
    <form className="stack" onSubmit={(event) => void handleSubmit(event)}>
      <PhotoField
        onChange={(next) => {
          change({ photo: next });
          setKeepsPhoto(false);
        }}
        photo={photo}
      />
      <FishFields fields={fields} onChange={change} species={species} />
      {/* A catch nobody else sees has no map area to choose from. */}
      {space && (
        <>
          <h2>Hvor den ble tatt</h2>
          <PositionField fields={fields} onChange={change} space={space} />
          {fields.latitude !== null &&
            (item.isMine ? (
              <LocationChoice fields={fields} onChange={change} space={space} />
            ) : (
              item.location === "hidden" && (
                <p className="withIcon">
                  <Icon name="lock" />
                  Stedet blir fortsatt skjult for andre.
                </p>
              )
            ))}
        </>
      )}
      {goesToApproval && (
        <p>
          Fangsten må godkjennes på nytt. Til da ser bare du og de som
          godkjenner den.
        </p>
      )}
      <ErrorText>{error}</ErrorText>
      <button className="button" disabled={isBusy} type="submit">
        {isBusy ? "Lagrer…" : goesToApproval ? "Send til godkjenning" : "Lagre"}
      </button>
    </form>
  );
}

export function EditCatchPage() {
  const { id = "" } = useParams();
  useTitle("Endre fangst");
  const { data, error, reload } = useLoad(`edit ${id}`, async (signal) => {
    const item = await getCatch(id, signal);
    const space = item.space
      ? await getSpace(item.space.slug, signal)
      : undefined;
    const species = space?.species ?? (await getSpecies(signal));
    // It keeps its species, also when that can no longer be chosen here.
    const { speciesId, speciesName: name } = item;
    const isListed = species.some((row) => row.id === speciesId);
    return {
      item,
      species:
        isListed || !speciesId || !name
          ? species
          : [...species, { id: speciesId, name }],
      space,
    };
  });
  return (
    <main className="stack">
      <Link to={`/app/fangst/${id}`}>Tilbake til fangsten</Link>
      <h1>{data && !data.item.isMine ? "Rett fangsten" : "Endre fangsten"}</h1>
      {error ? (
        <LoadError error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : data.item.can.edit ? (
        <EditForm {...data} />
      ) : (
        <p>Du kan ikke endre denne fangsten.</p>
      )}
    </main>
  );
}
