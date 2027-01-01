import { encode } from "uqr";
import { getSignAddress } from "../../api/spaces";
import {
  ErrorText,
  LoadError,
  Loading,
  useLoad,
  useTitle,
} from "../../components/ui";
import { useSpace } from "./SpacePages";

// Level Q can still be read with about a quarter of the code scratched or
// covered. The border is the white edge that cameras need around the code.
function QrCode({ text }: { text: string }) {
  const { data, size } = encode(text, { ecc: "Q", border: 4 });
  const path = data
    .flatMap((row, y) =>
      row.map((isDark, x) => (isDark ? `M${x} ${y}h1v1h-1z` : "")),
    )
    .join("");
  return (
    <svg
      aria-label={`QR-kode til ${text}`}
      className="qrCode"
      role="img"
      shapeRendering="crispEdges"
      viewBox={`0 0 ${size} ${size}`}
    >
      <rect fill="#fff" height={size} width={size} />
      <path d={path} fill="#000" />
    </svg>
  );
}

// A sign to print, laminate and hang up at the vald.
export function SignPage() {
  const { space } = useSpace();
  useTitle(`QR-kode for ${space.name}`);
  const { data, error, reload } = useLoad(space.slug, (signal) =>
    getSignAddress(space.slug, signal),
  );
  if (!space.allowed.includes("members.manage")) {
    return (
      <main>
        <ErrorText>Bare administratorer kan skrive ut skiltet.</ErrorText>
      </main>
    );
  }
  if (error || !data) {
    return (
      <main>
        {error ? <LoadError error={error} onRetry={reload} /> : <Loading />}
      </main>
    );
  }
  const address = data.url.replace(/^https?:\/\//, "");
  return (
    <main className="stack">
      <div className="stack noPrint">
        <h1>QR-kode for {space.name}</h1>
        <p>
          Skriv ut skiltet, laminer det og heng det opp ved valdet. Fiskere
          skanner koden og{" "}
          {space.guestReports
            ? "registrerer fangsten, med eller uten konto. Du godkjenner den før den vises."
            : "lager konto for å bli med. De trenger ingen invitasjon."}
        </p>
        <button
          className="button"
          onClick={() => window.print()}
          type="button"
        >
          Skriv ut skiltet
        </button>
        <small>
          Koden går ikke ut. Prøv å skanne den med din egen telefon før du
          laminerer.
        </small>
      </div>
      <section aria-label="Skiltet" className="panel sign">
        <h2>{space.name}</h2>
        <p>Registrer fangsten din her</p>
        <QrCode text={data.url} />
        <ol>
          <li>Skann koden med kameraet på telefonen</li>
          {space.guestReports ? (
            <>
              <li>Fyll ut, også om du ikke fikk noe</li>
              <li>Send. Du trenger ikke konto</li>
            </>
          ) : (
            <>
              <li>Lag konto eller logg inn</li>
              <li>Registrer fangsten</li>
            </>
          )}
        </ol>
        <p className="signAddress">{address}</p>
      </section>
    </main>
  );
}
