import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  getCatches,
  getOwnCatches,
  getWaitingCatches,
  type CatchList,
  type SharedCatch,
} from "../../api/sharedCatches";
import { Icon } from "../../components/Icon";
import { LoadError, Loading, useLoad, useTitle } from "../../components/ui";
import { useSession } from "../account/session";
import { useSpace } from "../spaces/SpacePages";
import { formatDate } from "../spaces/text";
import { CatchItem } from "./CatchItem";
import { getView, saveView } from "./lastView";
import { CatchesMap, type Insets } from "./maps";
import { UnsentList, useUnsent } from "./UnsentCatches";
import {
  BAIT_NAMES,
  formatLength,
  formatWeight,
  getSmallPhoto,
  getSummary,
  getTitle,
  STATUS_NAMES,
} from "./text";

const FILTERS = ["search", "year", "speciesId", "bait"];
const SEARCH_DELAY = 300;

// The server sends the newest first. The names are used in the address.
const SORTS: Array<[value: string, text: string]> = [
  ["oldest", "Eldste først"],
  ["heaviest", "Tyngste først"],
  ["lightest", "Letteste først"],
];
const NEWEST_FIRST = "Nyeste først";

// Fish of the same weight stay in order of date. Those without a weight come
// last either way.
function sortCatches(catches: SharedCatch[], sort: string | null) {
  if (sort === "oldest") return [...catches].reverse();
  if (sort !== "heaviest" && sort !== "lightest") return catches;
  const direction = sort === "heaviest" ? -1 : 1;
  return [...catches].sort((a, b) => {
    if (a.weight === null || b.weight === null) {
      return Number(a.weight === null) - Number(b.weight === null);
    }
    return direction * (a.weight - b.weight);
  });
}

// The filters are in the address, so they are still there after opening a
// catch and going back.
function useFilters() {
  const [params, setParams] = useSearchParams();
  return {
    params,
    change(name: string, value: string) {
      setParams(
        (current) => {
          if (value) current.set(name, value);
          else current.delete(name);
          return current;
        },
        { replace: true },
      );
    },
    // Keeps the order, which does not leave anything out.
    clear: () =>
      setParams(
        (current) => {
          for (const name of FILTERS) current.delete(name);
          return current;
        },
        { replace: true },
      ),
  };
}

function FilterSelect({
  all,
  label,
  name,
  options,
}: {
  all: string;
  label: string;
  name: string;
  options: Array<[value: string, text: string]>;
}) {
  const { params, change } = useFilters();
  return (
    <select
      aria-label={label}
      onChange={(event) => change(name, event.target.value)}
      value={params.get(name) ?? ""}
    >
      <option value="">{all}</option>
      {options.map(([value, text]) => (
        <option key={value} value={value}>
          {text}
        </option>
      ))}
    </select>
  );
}

function YearAndSpecies({ list }: { list: CatchList }) {
  return (
    <>
      <FilterSelect
        all="Alle år"
        label="År"
        name="year"
        options={list.years.map((year) => [String(year), String(year)])}
      />
      <FilterSelect
        all="Alle arter"
        label="Art"
        name="speciesId"
        options={list.species.map(({ id, name }) => [String(id), name])}
      />
    </>
  );
}

function Search() {
  const { params, change } = useFilters();
  const [search, setSearch] = useState(params.get("search") ?? "");
  useEffect(() => {
    if (search.trim() === (params.get("search") ?? "")) return;
    const timer = setTimeout(() => change("search", search.trim()), SEARCH_DELAY);
    return () => clearTimeout(timer);
  }, [search]);
  return (
    <input
      aria-label="Søk på fisker eller agn"
      onChange={(event) => setSearch(event.target.value)}
      placeholder="Søk på fisker eller agn"
      type="search"
      value={search}
    />
  );
}

function getCountText({ catches, isCut }: CatchList) {
  if (catches.length === 0) return "Ingen fangster passer med valgene.";
  const count = isCut
    ? "De 1000 nyeste fangstene"
    : catches.length === 1
      ? "1 fangst"
      : `${catches.length} fangster`;
  const withoutPin = catches.filter((item) => !item.position).length;
  return withoutPin > 0 ? `${count}, ${withoutPin} uten sted på kartet` : count;
}

// Every catch as a list, over the map. Opens at the one that is showing.
function ListDialog({
  catches,
  list,
  selectedId,
  onClose,
  onSelect,
}: {
  catches: SharedCatch[]; // The ones in the list, in the chosen order
  list: CatchList;
  selectedId?: number;
  onClose: () => void;
  onSelect: (id: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    dialog.current
      ?.querySelector("[aria-current]")
      ?.scrollIntoView({ block: "center" });
  }, []);

  // A new order is read from the top.
  const rows = useRef<HTMLUListElement>(null);
  const sort = useFilters().params.get("sort");
  const shownSort = useRef(sort);
  useEffect(() => {
    if (shownSort.current === sort) return;
    shownSort.current = sort;
    if (rows.current) rows.current.scrollTop = 0;
  }, [sort]);
  return (
    <dialog
      aria-labelledby="listTitle"
      className="listDialog"
      onClick={(event) => {
        // Only outside the content, which covers the dialog itself.
        if (event.target === event.currentTarget) dialog.current?.close();
      }}
      onClose={onClose}
      ref={dialog}
    >
      <div className="listContent">
        <div className="listTop">
          <div className="dialogHeader">
            <h2 id="listTitle">Fangster</h2>
            <button
              className="roundButton"
              onClick={() => dialog.current?.close()}
              type="button"
            >
              <Icon name="close" />
              <span className="visuallyHidden">Lukk lista</span>
            </button>
          </div>
          <div className="filters" role="search">
            <Search />
            <YearAndSpecies list={list} />
            <FilterSelect
              all="Alle agn"
              label="Agn"
              name="bait"
              options={[...Object.entries(BAIT_NAMES), ["other", "Annet"]]}
            />
          </div>
          <div className="listOrder">
            <p role="status">{getCountText(list)}</p>
            <FilterSelect
              all={NEWEST_FIRST}
              label="Rekkefølge"
              name="sort"
              options={SORTS}
            />
          </div>
        </div>
        <ul className="catchRows" ref={rows}>
          {catches.map((item) => (
            <li key={item.id}>
              <button
                aria-current={item.id === selectedId ? "true" : undefined}
                onClick={() => {
                  onSelect(item.id);
                  dialog.current?.close();
                }}
                type="button"
              >
                <CatchPicture item={item} />
                <span>
                  <strong>{getTitle(item)}</strong>
                  <small>{getSummary(item)}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  );
}

function CatchPicture({ item }: { item: SharedCatch }) {
  return item.photo ? (
    <img
      alt=""
      className="catchPicture"
      decoding="async"
      loading="lazy"
      src={getSmallPhoto(item.photo)}
    />
  ) : (
    <span className="catchPicture">
      <Icon name="fish" />
    </span>
  );
}

function getDetails(item: SharedCatch) {
  return [
    item.weight !== null && item.length !== null && formatLength(item.length),
    item.bait && `Tatt på ${BAIT_NAMES[item.bait].toLowerCase()}`,
    item.released !== null && (item.released ? "Sluppet ut" : "Tatt med hjem"),
    item.location === "hidden" && "Skjult sted",
    item.location === "none" && "Uten sted på kartet",
    item.status && item.status !== "approved" && STATUS_NAMES[item.status],
  ]
    .filter(Boolean)
    .join(". ");
}

function ShownCatch({ item }: { item: SharedCatch }) {
  const size =
    item.weight !== null
      ? formatWeight(item.weight)
      : item.length !== null && formatLength(item.length);
  const details = getDetails(item);
  return (
    <div aria-live="polite" className="shownCatch">
      <CatchPicture item={item} />
      <h2>
        {item.speciesName ?? "Ukjent art"}{" "}
        {size && <span>{size}</span>}
      </h2>
      <div className="shownText">
        <p>
          {item.name && (
            <>
              Tatt av {item.name} <br />
            </>
          )}
          {formatDate(item.date)}
        </p>
        {details && <small>{details}.</small>}
        <Link to={`/app/fangst/${item.id}`}>Se hele fangsten</Link>
      </div>
    </div>
  );
}

function Stepper({
  index,
  count,
  order,
  onStep,
}: {
  index: number;
  count: number;
  order: string;
  onStep: (index: number) => void;
}) {
  const text = `${index + 1} av ${count}`;
  return (
    <div className="stepper">
      <button
        className="roundButton"
        disabled={index === 0}
        onClick={() => onStep(index - 1)}
        type="button"
      >
        <Icon name="left" />
        <span className="visuallyHidden">Forrige fangst</span>
      </button>
      <button
        className="roundButton"
        disabled={index === count - 1}
        onClick={() => onStep(index + 1)}
        type="button"
      >
        <Icon name="right" />
        <span className="visuallyHidden">Neste fangst</span>
      </button>
      <input
        aria-label={`Bla i fangstene, ${order.toLowerCase()}`}
        aria-valuetext={text}
        max={count}
        min={1}
        onChange={(event) => onStep(Number(event.target.value) - 1)}
        type="range"
        value={index + 1}
      />
      <span>{text}</span>
    </div>
  );
}

// Measures what lies over the map, so that the pins can be kept clear of it.
// The style sheet uses the same numbers.
function useInsets() {
  const [page, setPage] = useState<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const insets = useRef<Insets>({ top: 0, left: 0, bottom: 0 });
  useLayoutEffect(() => {
    if (!page || !panel.current) return;
    const text = panel.current;
    const measure = () => {
      const { width } = page.getBoundingClientRect();
      // Not the notice about unsent catches, which leaves too little of a
      // small phone to fit every pin in.
      const top =
        document.querySelector(".topBar")?.getBoundingClientRect().bottom ?? 0;
      const box = text.getBoundingClientRect();
      const isBeside = box.width < width * 0.7;
      insets.current = {
        top,
        left: isBeside ? box.right : 0,
        bottom: isBeside ? 0 : window.innerHeight - box.top,
      };
      page.style.setProperty("--under", `${insets.current.bottom}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(page);
    observer.observe(text);
    return () => observer.disconnect();
  }, [page]);
  const getInsets = useCallback(() => insets.current, []);
  return { getInsets, page: setPage, panel };
}

// The map fills the screen and the page itself never scrolls. One catch at a
// time is shown over it, and the rest are a step, a pin or the list away.
export function SpaceCatchesPage() {
  const { space } = useSpace();
  useTitle(space.name);
  const { params, clear } = useFilters();
  const [shownId, setShownId] = useState(() => getView(space.slug).id);
  const [isListOpen, setIsListOpen] = useState(false);
  const { getInsets, page, panel } = useInsets();
  const query = new URLSearchParams(
    FILTERS.flatMap((name) => {
      const value = params.get(name);
      return value ? [[name, value]] : [];
    }),
  ).toString();
  const { data, error, reload } = useLoad(`${space.slug}?${query}`, (signal) =>
    getCatches(space.slug, query, signal),
  );

  // Keeps the last answer on the screen while a new filter loads.
  const last = useRef<CatchList | undefined>(undefined);
  if (data) last.current = data;
  const list = data ?? last.current;

  // The first one, until the person chooses. The arrows follow the same order
  // as the list.
  const sort = params.get("sort");
  const catches = useMemo(
    () => sortCatches(list?.catches ?? [], sort),
    [list, sort],
  );
  const index = Math.max(
    catches.findIndex(({ id }) => id === shownId),
    0,
  );
  const shown = catches[index] as SharedCatch | undefined;
  useEffect(() => {
    if (!shown) return;
    const address = new URLSearchParams(query);
    if (sort) address.set("sort", sort);
    saveView(space.slug, { id: shown.id, query: address.toString() });
  }, [shown?.id, query, sort, space.slug]);

  if (error && !data) {
    return (
      <main>
        <LoadError error={error} onRetry={reload} />
      </main>
    );
  }
  if (!list) {
    return (
      <main>
        <Loading />
      </main>
    );
  }

  // Catches at the same spot share a pin. Each tap shows the next of them.
  function selectNext(ids: number[]) {
    const current = shown ? ids.indexOf(shown.id) : -1;
    setShownId(ids[(current + 1) % ids.length]);
  }

  const canSubmit = space.allowed.includes("catches.submit");
  return (
    <main className="mapPage" ref={page}>
      <h1 className="visuallyHidden">Fangster i {space.name}</h1>
      <section aria-label="Kart" className="mapScreen">
        <CatchesMap
          area={space.area}
          catches={list.catches}
          getInsets={getInsets}
          onSelect={selectNext}
          selected={shown}
          slug={space.slug}
        />
      </section>
      <section aria-label="Fangst" className="mapPanel" ref={panel}>
        {shown ? (
          <div className="shownColumn">
            <ShownCatch item={shown} />
            <Stepper
              count={catches.length}
              index={index}
              order={
                SORTS.find(([value]) => value === sort)?.[1] ?? NEWEST_FIRST
              }
              onStep={(next) => setShownId(catches[next].id)}
            />
          </div>
        ) : query ? (
          <div className="shownColumn stack">
            <p role="status">{getCountText(list)}</p>
            <button className="button secondary" onClick={clear} type="button">
              Vis alle
            </button>
          </div>
        ) : (
          <div className="shownColumn stack">
            <h2>Ingen fangster ennå</h2>
            <p>
              {canSubmit
                ? "Fangstene vises her når noen har registrert den første."
                : "Fangstene vises her når den første er godkjent."}
            </p>
            {canSubmit && (
              <Link className="button" to={`/app/ny-fangst?sted=${space.slug}`}>
                Registrer den første
              </Link>
            )}
          </div>
        )}
        {(shown || query) && (
          <div className="mapFilters">
            <YearAndSpecies list={list} />
            <button
              className="button secondary withIcon"
              onClick={() => setIsListOpen(true)}
              type="button"
            >
              <Icon name="list" />
              Liste
            </button>
          </div>
        )}
      </section>
      {isListOpen && (
        <ListDialog
          catches={catches}
          list={list}
          onClose={() => setIsListOpen(false)}
          onSelect={setShownId}
          selectedId={shown?.id}
        />
      )}
    </main>
  );
}

export function OwnCatchesPage() {
  useTitle("Mine fangster");
  const { data, error, reload } = useLoad("own", getOwnCatches);
  const { items, sentCount } = useUnsent();
  const { refresh } = useSession();

  // Something may have been sent back since the app was opened.
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (sentCount > 0) reload();
  }, [sentCount]);

  const returned =
    data?.filter((item) => item.status === "returned" && item.can.edit) ?? [];
  const rest = data?.filter((item) => !returned.includes(item)) ?? [];
  return (
    <main className="stack">
      <h1>Mine fangster</h1>
      <UnsentList />
      {returned.length > 0 && (
        <section className="stack">
          <h2>Må rettes</h2>
          {returned.map((item) => (
            <CatchItem item={item} key={item.id} showSpace />
          ))}
        </section>
      )}
      {error ? (
        <LoadError error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : data.length === 0 && items.length === 0 ? (
        <p>
          Her samles fangstene du registrerer, uansett hvilken gruppe eller
          hvilket vald de er i.
        </p>
      ) : (
        <>
          {rest.length > 0 && items.length + returned.length > 0 && (
            <h2>Alle andre</h2>
          )}
          {rest.map((item) => (
            <CatchItem item={item} key={item.id} showSpace />
          ))}
        </>
      )}
    </main>
  );
}

export function WaitingPage() {
  const { space } = useSpace();
  useTitle("Godkjenn fangster");
  const { data, error, reload } = useLoad(space.slug, (signal) =>
    getWaitingCatches(space.slug, signal),
  );
  return (
    <main className="stack">
      <h1>Godkjenn fangster</h1>
      {error ? (
        <LoadError error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : data.length === 0 ? (
        <p>Ingen fangster venter.</p>
      ) : (
        <ul className="panel list">
          {data.map((item) => (
            <li key={item.id}>
              <Link className="listRow" to={`/app/fangst/${item.id}`}>
                <span>
                  <strong>{getTitle(item)}</strong>
                  <small>
                    {[item.name, formatDate(item.date)].filter(Boolean).join(", ")}
                  </small>
                </span>
                {item.isFromGuest && <span className="tag">Uten konto</span>}
                {(item.revision ?? 1) > 1 && <span className="tag">Endret</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
