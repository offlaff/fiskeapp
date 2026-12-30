import { useState } from "react";
import { Link } from "react-router-dom";
import {
  downloadCatches,
  getSeasons,
  type SeasonRow,
} from "../../api/sharedCatches";
import {
  ErrorText,
  LoadError,
  Loading,
  useAction,
  useLoad,
  useTitle,
} from "../../components/ui";
import { useSpace } from "./SpacePages";

const weightFormat = new Intl.NumberFormat("nb-NO", {
  maximumFractionDigits: 1,
  minimumFractionDigits: 1,
});

function getTotal(rows: SeasonRow[]) {
  const sum = (key: "count" | "weighed" | "weight" | "released") =>
    rows.reduce((total, row) => total + row[key], 0);
  return {
    count: sum("count"),
    weighed: sum("weighed"),
    weight: sum("weight"),
    released: sum("released"),
  };
}

function Cells({ row }: { row: ReturnType<typeof getTotal> }) {
  return (
    <>
      <td>{row.count}</td>
      <td>{row.weighed > 0 ? weightFormat.format(row.weight) : "–"}</td>
      <td>
        {row.weighed > 0 ? weightFormat.format(row.weight / row.weighed) : "–"}
      </td>
      <td>{row.released}</td>
    </>
  );
}

function Season({
  year,
  rows,
  base,
}: {
  year: number | null;
  rows: SeasonRow[];
  base: string;
}) {
  const total = getTotal(rows);
  const missing = total.count - total.weighed;
  const getLink = (row?: SeasonRow) =>
    `${base}?${new URLSearchParams({
      ...(year && { year: String(year) }),
      ...(row?.speciesId && { speciesId: String(row.speciesId) }),
    }).toString()}`;
  return (
    <section className="panel season">
      <h2>{year ? <Link to={getLink()}>{year}</Link> : "Uten dato"}</h2>
      <table>
        <thead>
          <tr>
            <th scope="col">Art</th>
            <th scope="col">Antall</th>
            <th scope="col">Kilo</th>
            <th scope="col">Snitt</th>
            <th scope="col">Sluppet</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.speciesId}>
              <th scope="row">
                {year && row.speciesId ? (
                  <Link to={getLink(row)}>{row.speciesName}</Link>
                ) : (
                  (row.speciesName ?? "Ukjent art")
                )}
              </th>
              <Cells row={row} />
            </tr>
          ))}
        </tbody>
        {rows.length > 1 && (
          <tfoot>
            <tr>
              <th scope="row">Alle</th>
              <Cells row={total} />
            </tr>
          </tfoot>
        )}
      </table>
      {missing > 0 && (
        <small>
          {missing === 1 ? "1 fangst" : `${missing} fangster`} uten vekt er ikke
          med i kilo og snitt.
        </small>
      )}
    </section>
  );
}

function saveFile(file: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

function Download({ slug, years }: { slug: string; years: number[] }) {
  const [year, setYear] = useState("");
  const [withHidden, setWithHidden] = useState(false);
  const { isBusy, error, run } = useAction();
  return (
    <section className="panel stack">
      <h2>Last ned fangstlista</h2>
      <p>
        En fil som åpnes i Excel, med de godkjente fangstene: dato, fisker, art,
        vekt, lengde, agn og sted.
      </p>
      <div className="field">
        <label htmlFor="exportYear">År</label>
        <select
          id="exportYear"
          onChange={(event) => setYear(event.target.value)}
          value={year}
        >
          <option value="">Alle år</option>
          {years.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </div>
      <label className="panel choice">
        <input
          checked={withHidden}
          onChange={(event) => setWithHidden(event.target.checked)}
          type="checkbox"
        />
        <span>
          <strong>Ta med skjulte steder</strong>
          <small>
            Fiskerne har valgt å skjule disse. Ikke del fila med andre.
          </small>
        </span>
      </label>
      <ErrorText>{error}</ErrorText>
      <button
        className="button"
        disabled={isBusy}
        onClick={() =>
          void run(async () =>
            saveFile(
              await downloadCatches(slug, year, withHidden),
              `fangster-${slug}${year && `-${year}`}.csv`,
            ),
          )
        }
        type="button"
      >
        {isBusy ? "Vent litt…" : "Last ned"}
      </button>
      <small>
        Fila inneholder navn. Hvem som laster ned, og når, blir lagret.
      </small>
    </section>
  );
}

export function SeasonsPage() {
  const { space } = useSpace();
  useTitle(`Sesonger i ${space.name}`);
  const { data, error, reload } = useLoad(space.slug, (signal) =>
    getSeasons(space.slug, signal),
  );
  if (error || !data) {
    return (
      <main>
        {error ? <LoadError error={error} onRetry={reload} /> : <Loading />}
      </main>
    );
  }
  const years = [...new Set(data.map((row) => row.year))];
  return (
    <main className="stack">
      <h1>Sesonger</h1>
      {data.length === 0 ? (
        <p>
          Her kommer antall fisk og vekt for hvert år når den første fangsten er{" "}
          {space.needsApproval ? "godkjent" : "registrert"}.
        </p>
      ) : (
        <>
          {space.needsApproval && <p>Bare godkjente fangster er med.</p>}
          {years.map((year) => (
            <Season
              base={`/app/sted/${space.slug}`}
              key={year}
              rows={data.filter((row) => row.year === year)}
              year={year}
            />
          ))}
          {space.allowed.includes("catches.export") && (
            <Download
              slug={space.slug}
              years={years.filter((year) => year !== null)}
            />
          )}
        </>
      )}
    </main>
  );
}
