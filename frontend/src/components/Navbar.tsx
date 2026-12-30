import { Link } from "react-router-dom";

type NavbarProps = {
  site: string;
};

export function Navbar({ site }: NavbarProps) {
  return (
    <nav aria-label="Hovedmeny">
      <ul className="nav">
        <li className="nav-item">
          <Link className="nav-link active" to={`/s/${site}`}>
            Fangst Kart
          </Link>
        </li>
        <li className="nav-item ms-auto">
          <Link className="nav-link" to={`/s/${site}/register`}>
            Registrer
          </Link>
        </li>
        <li className="nav-item">
          <Link className="nav-link" to={`/s/${site}/login`}>
            Logg inn
          </Link>
        </li>
        <li className="fangstCallOut">
          Logg inn for å legge inn egen fangst
        </li>
      </ul>
    </nav>
  );
}
