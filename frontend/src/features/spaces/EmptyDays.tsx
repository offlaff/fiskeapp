import {
  deleteEmptyDay,
  getEmptyDays,
  type EmptyDay,
} from "../../api/sharedCatches";
import {
  ConfirmButton,
  LoadError,
  Loading,
  useLoad,
} from "../../components/ui";
import { formatDate } from "./text";

const getCount = (count: number) => (count === 1 ? "1 dag" : `${count} dager`);

// One row for each person and day. Only for those who approve catches.
export function EmptyDays({ slug }: { slug: string }) {
  const { data, error, reload } = useLoad(`empty ${slug}`, (signal) =>
    getEmptyDays(slug, signal),
  );
  if (error) return <LoadError error={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const years = new Map<string, EmptyDay[]>();
  for (const day of data.days) {
    const year = day.date.slice(0, 4);
    years.set(year, [...(years.get(year) ?? []), day]);
  }
  return (
    <section className="panel stack">
      <h2>Dager uten fangst</h2>
      {years.size === 0 ? (
        <p>Her kommer de som har sagt fra at de fisket uten å få noe.</p>
      ) : (
        <p>Hver rad er én fisker på én dag. Bare de som godkjenner, ser dem.</p>
      )}
      {data.isCut && <p>Bare de {data.days.length} nyeste vises.</p>}
      {[...years].map(([year, days]) => (
        <details key={year}>
          <summary>
            {year}: {getCount(days.length)}
          </summary>
          <ul className="emptyDays">
            {days.map((day) => (
              <li key={day.id}>
                <span>
                  {formatDate(day.date)}, {day.name ?? "slettet konto"}
                  {!day.hasAccount && day.name && <small>Uten konto</small>}
                </span>
                <ConfirmButton
                  confirmLabel="Ja, slett"
                  label="Slett"
                  onConfirm={async () => {
                    await deleteEmptyDay(slug, day.id);
                    reload();
                  }}
                  question="Dagen blir borte for godt."
                />
              </li>
            ))}
          </ul>
        </details>
      ))}
    </section>
  );
}
