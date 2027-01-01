import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";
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
import {
  getSpace,
  getSpaceOrKnown,
  type SpaceDetails,
} from "../../api/spaces";
import { Icon } from "../../components/Icon";
import { useUnsavedChanges } from "../../components/UnsavedChanges";
import {
  ErrorText,
  Field,
  FieldError,
  getErrorProps,
  LoadError,
  Loading,
  useLoad,
  useTitle,
} from "../../components/ui";
import { useSession, useUser } from "../account/session";
import { checkFields, type FieldErrors } from "./checkFields";
import {
  clearDraft,
  createSubmissionId,
  loadDraft,
  saveDraft,
  toForm,
  type CatchFields,
} from "./draft";
import { getAreaBounds, getStartBounds, PickerMap } from "./maps";
import { shrinkPhoto } from "./photo";
import {
  BAIT_NAMES,
  getToday,
  ORIGIN_NAMES,
  SEX_NAMES,
  toField,
} from "./text";
import { isTemporary, useUnsent } from "./UnsentCatches";

const LOCATION_TIMEOUT = 20000;

type Change = (values: Partial<CatchFields>) => void;

// Messages at the fields. show() returns false when nothing was wrong, and
// otherwise moves to the first field with a message.
export function useFieldErrors(form: RefObject<HTMLFormElement | null>) {
  const [errors, setErrors] = useState<FieldErrors>({});
  const [shownCount, setShownCount] = useState(0);
  useEffect(() => {
    form.current?.querySelector<HTMLElement>("[aria-invalid]")?.focus();
  }, [form, shownCount]);
  return {
    errors,
    show(next: FieldErrors) {
      setErrors(next);
      setShownCount((count) => count + 1);
      return Object.keys(next).length > 0;
    },
    // A message goes away when its field is changed.
    forget(values: Partial<CatchFields>) {
      const names = Object.keys(values);
      if (names.includes("length")) names.push("weight"); // One is enough.
      setErrors((current) =>
        Object.fromEntries(
          Object.entries(current).filter(([name]) => !names.includes(name)),
        ),
      );
    },
  };
}

// These have a place in the form for their message. The rest go at the bottom.
const FIELD_NAMES = [
  "slug",
  "speciesId",
  "weight",
  "length",
  "date",
  "baitInfo",
  "name",
];

export function getFieldErrors(error: unknown): FieldErrors {
  return error instanceof ApiError &&
    Object.keys(error.fields).every((name) => FIELD_NAMES.includes(name))
    ? error.fields
    : {};
}

export function getEmptyFields(slug: string, name: string): CatchFields {
  return {
    slug,
    name,
    speciesId: "",
    weight: "",
    length: "",
    date: getToday(),
    bait: "",
    baitInfo: "",
    sex: "",
    origin: "",
    released: "",
    location: "exact",
    latitude: null,
    longitude: null,
    photo: null,
    submissionId: createSubmissionId(),
  };
}

export function PhotoField({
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

export function PositionField({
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

export function LocationChoice({
  fields,
  space,
  isGuest = false,
  onChange,
}: {
  fields: CatchFields;
  space?: SpaceDetails;
  isGuest?: boolean; // Has no account, and cannot open the catch later
  onChange: Change;
}) {
  const choices = [
    ["exact", "Vis stedet på kartet", getExactHint(space)],
    [
      "hidden",
      "Skjul stedet",
      space?.type === "vald"
        ? `Bare ${isGuest ? "" : "du og "}de som godkjenner, ser hvor.`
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
export function Audience({ space }: { space: SpaceDetails }) {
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

export function FishFields({
  errors,
  fields,
  species,
  onChange,
}: {
  errors: FieldErrors;
  fields: CatchFields;
  species: Species[];
  onChange: Change;
}) {
  const text = (name: "name" | "weight" | "length" | "date" | "baitInfo") => ({
    error: errors[name],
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
          {...getErrorProps("speciesId", errors.speciesId)}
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
        <FieldError id="speciesId">{errors.speciesId}</FieldError>
      </div>
      <p className="fieldNote">Fyll inn vekt, lengde eller begge.</p>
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
        <ChoiceField
          label="Kjønn"
          name="sex"
          names={SEX_NAMES}
          onChange={onChange}
          value={fields.sex}
        />
        <ChoiceField
          label="Vill eller merket?"
          name="origin"
          names={ORIGIN_NAMES}
          onChange={onChange}
          value={fields.origin}
        />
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

// The ones that can be left open.
function ChoiceField({
  label,
  name,
  names,
  value,
  onChange,
}: {
  label: string;
  name: "sex" | "origin";
  names: Record<string, string>;
  value: string;
  onChange: Change;
}) {
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <select
        id={name}
        onChange={(event) => onChange({ [name]: event.target.value })}
        value={value}
      >
        <option value="">Vet ikke</option>
        {Object.entries(names).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

export function NewCatchPage() {
  const [params] = useSearchParams();
  const unsentId = params.get("usendt") ?? "";
  // A form of its own for each, so that they never mix.
  return <NewCatchForm key={unsentId} unsentId={unsentId} />;
}

// unsentId is a catch the server refused, which the person is now correcting.
function NewCatchForm({ unsentId }: { unsentId: string }) {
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
  const unsent = useUnsent();
  const [refused] = useState(() =>
    unsent.items.find(({ fields }) => fields.submissionId === unsentId),
  );
  const [draft] = useState(() => {
    const saved = refused?.fields ?? loadDraft(user.id);
    const isMember = places.some((space) => space.slug === saved?.slug);
    return saved && { ...saved, slug: isMember ? saved.slug : "" };
  });
  const [isRestored, setIsRestored] = useState(Boolean(draft && !refused));
  const [fields, setFields] = useState(() => draft ?? getStart());
  const [kept, setKept] = useState("all");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(refused?.error ?? null);
  const form = useRef<HTMLFormElement>(null);
  const { errors, show, forget } = useFieldErrors(form);
  // The person may go on to something else while it is sending.
  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);

  const { data: space, ...loading } = useLoad(fields.slug, async (signal) =>
    fields.slug ? getSpaceOrKnown(fields.slug, signal) : undefined,
  );

  function change(values: Partial<CatchFields>) {
    forget(values);
    setFields((current) => {
      const next = { ...current, ...values };
      // The refused one is already kept, and there may be a draft as well.
      if (!refused) setKept(saveDraft(user.id, next));
      return next;
    });
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (isBusy) return;
    setError(null);
    if (show(checkFields(fields))) return;

    setIsBusy(true);
    // From here it is among the unsent ones, so it is sent also if this page is
    // closed. The draft goes first, because there may not be room for both.
    if (!refused) clearDraft(user.id);
    const isKept = unsent.keep(fields);
    if (!isKept && !refused) setKept(saveDraft(user.id, fields));
    try {
      const saved = isKept
        ? await unsent.send(fields.submissionId)
        : await createCatch(fields.slug, await toForm(fields));
      if (!isKept) {
        if (refused) unsent.remove(fields.submissionId);
        else clearDraft(user.id);
      }
      if (!isOpen.current) return;
      await navigate(saved ? `/app/fangst/${saved.id}` : "/app/fangster", {
        replace: true,
      });
    } catch (caught) {
      if (!isOpen.current) return;
      if (isKept && isTemporary(caught)) {
        await navigate("/app/fangster", { replace: true });
        window.scrollTo(0, 0); // The notice and the catch are at the top.
        return;
      }
      // The form is still on the phone, and is shown again after the login.
      if (caught instanceof ApiError && caught.status === 401) setUser(null);
      if (isKept && !refused) {
        // Something to correct here and now, so it is a draft again.
        unsent.remove(fields.submissionId);
        setKept(saveDraft(user.id, fields));
      }
      if (!show(getFieldErrors(caught))) setError(getMessage(caught));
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
      <form
        className="stack"
        noValidate
        onSubmit={(event) => void handleSubmit(event)}
        ref={form}
      >
        <h1>{refused ? "Rett fangsten" : "Registrer fangst"}</h1>
        {isRestored && (
          <section className="panel notice stack">
            <p>Du har en fangst som ikke er sendt. Den er hentet fram igjen.</p>
            <button
              className="button secondary"
              onClick={() => {
                clearDraft(user.id);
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
            {...getErrorProps("slug", errors.slug)}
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
          <FieldError id="slug">{errors.slug}</FieldError>
        </div>
        {space?.allowed.includes("emptyDays.submit") && (
          <Link to={`/app/vald/${space.slug}/ingen-fangst`}>
            Fikk du ingenting? Si fra her
          </Link>
        )}
        <PhotoField
          onChange={(photo) => change({ photo })}
          photo={fields.photo}
        />
        {loading.error !== undefined && (
          <LoadError error={loading.error} onRetry={loading.reload} />
        )}
        <FishFields
          errors={errors}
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
    name: item.name ?? "",
    speciesId: String(item.speciesId ?? ""),
    weight: toField(item.weight),
    length: toField(item.length),
    date: item.date,
    bait: item.bait ?? "",
    baitInfo: item.baitInfo ?? "",
    sex: item.sex ?? "",
    origin: item.origin ?? "",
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
  const { refresh } = useSession();
  const [start] = useState(() => getFields(item));
  const [fields, setFields] = useState(start);
  const [keepsPhoto, setKeepsPhoto] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const photo = fields.photo ?? (keepsPhoto ? item.photo : null);
  const form = useRef<HTMLFormElement>(null);
  const { errors, show, forget } = useFieldErrors(form);
  const { allowLeaving, unsavedDialog } = useUnsavedChanges(
    !keepsPhoto || JSON.stringify(fields) !== JSON.stringify(start),
  );
  const change: Change = (values) => {
    forget(values);
    setFields((current) => ({ ...current, ...values }));
  };

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (isBusy) return;
    setError(null);
    // An old catch may be in no group or vald.
    const { slug: _slug, ...mistakes } = checkFields(
      fields,
      item.name !== null,
    );
    if (show(mistakes)) return;
    setIsBusy(true);
    try {
      const data = await toForm(fields);
      data.append("revision", String(item.revision ?? ""));
      if (!photo) data.append("removePhoto", "true");
      await updateCatch(item.id, data);
      allowLeaving();
      void refresh(); // The number of catches to correct may be lower now.
      await navigate(`/app/fangst/${item.id}`, { replace: true });
    } catch (caught) {
      if (!show(getFieldErrors(caught))) setError(getMessage(caught));
      setIsBusy(false);
    }
  }

  const goesToApproval =
    item.isMine &&
    space?.needsApproval &&
    !(space.allowed.includes("catches.approve") && item.status === "approved");
  return (
    <form
      className="stack"
      noValidate
      onSubmit={(event) => void handleSubmit(event)}
      ref={form}
    >
      {unsavedDialog}
      <PhotoField
        onChange={(next) => {
          change({ photo: next });
          setKeepsPhoto(false);
        }}
        photo={photo}
      />
      <FishFields
        errors={errors}
        fields={fields}
        onChange={change}
        species={species}
      />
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
