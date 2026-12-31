import { Link } from "react-router-dom";
import { getSafety, removeBlock } from "../../api/safety";
import {
  ErrorText,
  LoadError,
  Loading,
  useAction,
  useLoad,
  useTitle,
} from "../../components/ui";
import { formatDate } from "../spaces/text";
import { ABOUT_NAMES, CATEGORY_NAMES } from "./text";

// What this person has reported, and who they have blocked.
export function SafetyPage() {
  useTitle("Trygghet");
  const { data, error, reload } = useLoad("safety", getSafety);
  const { isBusy, error: failed, run } = useAction();
  return (
    <main className="stack">
      <Link to="/app/meg">Til Meg</Link>
      <h1>Trygghet</h1>
      <p>
        Vil du rapportere eller blokkere noen, åpne fangsten eller medlemmet det
        gjelder, og velg «Rapporter eller blokker».
      </p>
      {error ? (
        <LoadError error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <section className="stack">
            <h2>Blokkert</h2>
            <ErrorText>{failed}</ErrorText>
            {data.blocked.length === 0 ? (
              <p>Du har ikke blokkert noen.</p>
            ) : (
              <ul className="panel list">
                {data.blocked.map((item) => (
                  <li className="listRow" key={item.id}>
                    <span className="grow">
                      <strong>{item.label ?? "Uten navn"}</strong>
                      <small>Siden {formatDate(item.createdAt)}</small>
                    </span>
                    <button
                      aria-label={`Opphev blokkeringen av ${item.label ?? "Uten navn"}`}
                      className="textButton"
                      disabled={isBusy}
                      onClick={() =>
                        void run(async () => {
                          await removeBlock(item.id);
                          reload();
                        })
                      }
                      type="button"
                    >
                      Opphev
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="stack">
            <h2>Dine rapporter</h2>
            {data.reported.length === 0 ? (
              <p>Du har ikke rapportert noe.</p>
            ) : (
              <ul className="panel list">
                {data.reported.map((item) => (
                  <li className="listRow" key={item.id}>
                    <span className="grow">
                      <strong>{CATEGORY_NAMES[item.category]}</strong>
                      <small>
                        {[
                          ABOUT_NAMES[item.about],
                          item.spaceName,
                          formatDate(item.createdAt),
                        ]
                          .filter(Boolean)
                          .join(", ")}
                      </small>
                    </span>
                    <span className="tag">
                      {item.isResolved ? "Ferdig" : "Venter"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}
