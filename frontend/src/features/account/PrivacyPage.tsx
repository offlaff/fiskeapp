import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useTitle } from "../../components/ui";
import { useSession } from "./session";

// What only the site owner can say. The page shows each one as missing, and
// itself as a draft, until all of them are filled in. docs/PRIVACY.md lists
// what else to check before the notice is used.
const UPDATED = "1. januar 2027";
const FACTS: Record<
  "controller" | "contact" | "database" | "transfer" | "minimumAge",
  string | null
> = {
  controller: null, // Name, and organisation number if there is one
  contact: null, // E-mail address for questions and requests
  database: null, // Who runs the database, and in which country
  transfer: null, // Whether data leaves the EEA, and on what terms
  minimumAge: null, // How old someone must be to make an account
};
const isDraft = Object.values(FACTS).includes(null);

function Fact({ name, missing }: { name: keyof typeof FACTS; missing: string }) {
  return FACTS[name] ?? <mark>Mangler: {missing}</mark>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel stack">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export function PrivacyPage() {
  useTitle("Personvern");
  const { user } = useSession();
  return (
    <main className="reading stack">
      <h1>Personvern</h1>
      {isDraft && (
        <p className="panel notice">
          Dette er et utkast. Det som er merket med «Mangler», må fylles ut før
          siden gjelder.
        </p>
      )}
      <p>
        Her står det hva Der tok an lagrer om deg, hvem som ser det, og hvordan
        du får det ut eller slettet. Sist endret {UPDATED}.
      </p>

      <Section title="Hvem har ansvaret?">
        <p>
          <Fact missing="navn på den ansvarlige" name="controller" /> er
          ansvarlig for opplysningene.
        </p>
        <p>
          Kontakt: <Fact missing="kontaktadresse" name="contact" />
        </p>
      </Section>

      <Section title="Hva vi lagrer">
        <ul>
          <li>
            <strong>Kontoen:</strong> navn, e-post og passord. Passordet er
            lagret slik at ingen kan lese det. Eldre kontoer kan også ha
            brukernavn og telefonnummer.
          </li>
          <li>
            <strong>Fangstene:</strong> navnet på fiskeren, art, vekt, lengde,
            kjønn på fisken, om den er vill eller merket, agn, dato, sted og
            bilde. Informasjon som ligger skjult i bildefila,
            som hvor bildet er tatt, blir fjernet fra nye bilder.
          </li>
          <li>
            <strong>Uten konto:</strong> registrerer du en fangst i et vald uten
            konto, lagrer vi det du fyller ut.
          </li>
          <li>
            <strong>Dager uten fangst:</strong> navnet på fiskeren, datoen og
            valdet, når du sier fra at du ikke fikk noe.
          </li>
          <li>
            <strong>Grupper og vald:</strong> hvor du er med og hvilken rolle du
            har.
          </li>
          <li>
            <strong>En logg:</strong> hvem som endrer roller, godkjenner eller
            fjerner fangster og laster ned fangstlister, og når.
          </li>
          <li>
            <strong>Rapporter og blokkeringer:</strong> hva du rapporterer, det
            du skriver om det, og hvem du har blokkert.
          </li>
          <li>
            <strong>På telefonen din:</strong> en innloggingskapsel som varer i
            30 dager, fangster som ikke er sendt ennå, og hvilket kart du sist
            så på. Vi bruker ikke kapsler til reklame eller statistikk.
          </li>
        </ul>
      </Section>

      <Section title="Hvem ser det?">
        <ul>
          <li>
            <strong>I en gruppe</strong> ser medlemmene navnet ditt og fangstene
            du registrerer der. Skjuler du stedet, ser bare du det.
          </li>
          <li>
            <strong>I et vald</strong> ser administratorene navnet og e-posten
            din. De som godkjenner fangster, ser også steder du har skjult, og
            dager uten fangst.
          </li>
          <li>
            <strong>Alle på internett</strong> kan se godkjente fangster i vald
            som har åpent kart, med navn, bilde og sted. Skjuler du stedet,
            vises ikke det.
          </li>
          <li>
            <strong>Administratorer i et vald</strong> kan laste ned lista over
            godkjente fangster med navn. Vi kan ikke slette filer de har lastet
            ned.
          </li>
          <li>
            <strong>De som behandler rapporter</strong> ser det som er
            rapportert, det du skriver, og navnet på kontoen det gjelder. De ser
            ikke hvem som rapporterte. Den du blokkerer, får ikke vite det.
          </li>
        </ul>
      </Section>

      <Section title="Tjenester vi bruker">
        <ul>
          <li>
            <strong>Fly.io</strong> kjører nettstedet, på en server i Stockholm.
          </li>
          <li>
            <strong>Databasen:</strong>{" "}
            <Fact missing="hvem som drifter den, og i hvilket land" name="database" />
          </li>
          <li>
            <strong>Cloudinary</strong> lagrer bildene.
          </li>
          <li>
            <strong>OpenStreetMap, jsDelivr og unpkg</strong> leverer kartet og
            deler av utseendet. De får IP-adressen din når du åpner sidene, og
            OpenStreetMap ser hvilken del av kartet du ser på.
          </li>
        </ul>
        <p>
          Utenfor EØS:{" "}
          <Fact
            missing="om opplysninger sendes ut av EØS, og på hvilke vilkår"
            name="transfer"
          />
        </p>
      </Section>

      <Section title="Hvorfor vi har lov">
        <ul>
          <li>
            Konto, medlemskap og fangster trenger vi for å gi deg tjenesten du
            har bedt om.
          </li>
          <li>
            Loggen, og fangstlista valdet beholder, bygger på en berettiget
            interesse: å holde tjenesten trygg, og å vite hva som er fisket i
            valdet.
          </li>
        </ul>
        <p>
          Aldersgrense: <Fact missing="aldersgrense" name="minimumAge" />
        </p>
      </Section>

      <Section title="Hvor lenge">
        <p>
          Vi lagrer opplysningene så lenge du har konto. Sletter du kontoen,
          skjer dette:
        </p>
        <ul>
          <li>
            Navn, e-post, passord, medlemskap og bilder blir slettet. Det blir
            også fangstene dine i grupper, og fangster som ikke er godkjent.
          </li>
          <li>
            Godkjente fangster i et vald blir stående i fangstlista med art,
            størrelse, agn og dato. Navnet, bildet og steder du har skjult, blir
            slettet. Et sted du har vist, blir stående.
          </li>
          <li>
            Loggen beholder hendelsene uten navnet ditt, og et nummer som viser
            at en konto er slettet.
          </li>
          <li>
            Rapporter blir stående uten navnet på kontoen din, men med det du
            skrev i dem. Vi har ikke bestemt hvor lenge. Blokkeringer blir
            slettet.
          </li>
          <li>
            Dager uten fangst blir stående i valdet uten navnet ditt.
          </li>
          <li>Sikkerhetskopier blir slettet innen tre måneder.</li>
        </ul>
        <p>
          Det du har sendt uten konto, blir stående til valdet sletter det.
          Avviser valdet en slik fangst, blir den slettet med en gang. Bruk
          kontaktadressen øverst hvis du vil ha noe rettet eller slettet.
        </p>
      </Section>

      <Section title="Rettighetene dine">
        <p>
          Du kan få se, rette, få med deg og slette opplysningene om deg. Du kan
          også protestere mot bruken eller be oss begrense den.
        </p>
        <p>
          {user ? (
            <>
              Du gjør det meste selv under <Link to="/app/meg">Meg</Link>.
            </>
          ) : (
            <>
              Du gjør det meste selv når du er{" "}
              <Link to="/app/logg-inn">logget inn</Link>, under «Meg».
            </>
          )}{" "}
          Kommer du ikke inn på kontoen, eller har noen andre registrert en
          fangst med navnet ditt, bruker du kontaktadressen øverst.
        </p>
        <p>
          Mener du at vi gjør noe feil, kan du klage til{" "}
          <a href="https://www.datatilsynet.no">Datatilsynet</a>.
        </p>
      </Section>
    </main>
  );
}
