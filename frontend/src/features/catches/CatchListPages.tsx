import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  getCatches,
  getOwnCatches,
  getWaitingCatches,
  type CatchList,
} from "../../api/sharedCatches";
import { LoadError, Loading, useLoad, useTitle } from "../../components/ui";
import { useSession } from "../account/session";
import { useSpace } from "../spaces/SpacePages";
import { formatDate } from "../spaces/text";
import { CatchItem } from "./CatchItem";
import { CatchesMap } from "./maps";
import { UnsentList, useUnsent } from "./UnsentCatches";
import { BAIT_NAMES, getSmallPhoto, getSummary, getTitle } from "./text";

const FILTERS = ["search", "year", "speciesId", "bait"];
const SEARCH_DELAY = 300;

// The filters are in the address, so they are still there after opening a
// catch and going back.
function Filters({ list }: { list?: CatchList }) {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get("search") ?? "");

  function change(name: string, value: string) {
    setParams(
      (current) => {
        if (value) current.set(name, value);
        else current.delete(name);
        return current;
      },
      { replace: true },
    );
  }

  useEffect(() => {
    if (search.trim() === (params.get("search") ?? "")) return;
    const timer = setTimeout(() => change("search", search.trim()), SEARCH_DELAY);
    return () => clearTimeout(timer);
  }, [search]);

  const select = (
    name: string,
    label: string,
    all: string,
    options: Array<[value: string, text: string]>,
  ) => (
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

  return (
    <div className="filters" role="search">
      <input
        aria-label="Søk på fisker eller agn"
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Søk på fisker eller agn"
        type="search"
        value={search}
      />
      {select(
        "year",
        "År",
        "Alle år",
        (list?.years ?? []).map((year) => [String(year), String(year)]),
      )}
      {select(
        "speciesId",
        "Art",
        "Alle arter",
        (list?.species ?? []).map(({ id, name }) => [String(id), name]),
      )}
      {select("bait", "Agn", "Alle agn", [
        ...Object.entries(BAIT_NAMES),
        ["other", "Annet"],
      ])}
    </div>
  );
}

export function SpaceCatchesPage() {
  const { space } = useSpace();
  useTitle(space.name);
  const [params, setParams] = useSearchParams();
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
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
  const last = useRef<{ slug: string; list: CatchList } | null>(null);
  if (data) last.current = { slug: space.slug, list: data };
  const list =
    data ??
    (last.current?.slug === space.slug ? last.current.list : undefined);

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

  const canSubmit = space.allowed.includes("catches.submit");
  const isEmpty = list.catches.length === 0;
  if (isEmpty && !query) {
    return (
      <main className="stack">
        <h1>Ingen fangster ennå</h1>
        <p>
          {canSubmit
            ? "Her kommer kartet og fangstene når noen har registrert den første."
            : "Her kommer kartet og fangstene når den første er godkjent."}
        </p>
        {canSubmit && (
          <Link className="button" to={`/app/ny-fangst?sted=${space.slug}`}>
            Registrer den første
          </Link>
        )}
      </main>
    );
  }

  const selected = list.catches.filter(({ id }) => selectedIds.includes(id));
  const withoutPin = list.catches.filter((item) => !item.position).length;
  return (
    <main className="catches">
      <h1 className="visuallyHidden">Fangster i {space.name}</h1>
      <section aria-label="Kart" className="mapColumn">
        <CatchesMap
          area={space.area}
          catches={list.catches}
          key={space.slug}
          onSelect={setSelectedIds}
          selected={selectedIds}
        />
        {selected.length > 0 && (
          <div aria-live="polite" className="panel selected">
            <div className="grow">
              {selected.length > 1 && (
                <b>{selected.length} fangster på samme sted</b>
              )}
              {selected.map((item) => (
                <Link key={item.id} to={`/app/fangst/${item.id}`}>
                  {item.photo && <img alt="" src={getSmallPhoto(item.photo)} />}
                  <span className="grow">
                    <strong>{getTitle(item)}</strong>
                    <span>{getSummary(item)}</span>
                  </span>
                </Link>
              ))}
            </div>
            <button
              aria-label="Lukk"
              onClick={() => setSelectedIds([])}
              type="button"
            >
              ×
            </button>
          </div>
        )}
      </section>
      <section aria-label="Liste" className="stack catchList">
        <Filters list={list} />
        <p role="status">
          {isEmpty
            ? "Ingen fangster passer med valgene."
            : `${list.isCut ? "De 1000 nyeste fangstene" : list.catches.length === 1 ? "1 fangst" : `${list.catches.length} fangster`}${withoutPin > 0 ? `, ${withoutPin} uten sted på kartet` : ""}`}
        </p>
        {isEmpty && (
          <button
            className="button secondary"
            onClick={() => setParams({}, { replace: true })}
            type="button"
          >
            Vis alle
          </button>
        )}
        <div className="catchGrid">
          {list.catches.map((item) => (
            <CatchItem
              isSelected={selectedIds.includes(item.id)}
              item={item}
              key={item.id}
            />
          ))}
        </div>
      </section>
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
                    {item.name}, {formatDate(item.date)}
                  </small>
                </span>
                {(item.revision ?? 1) > 1 && <span className="tag">Endret</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
