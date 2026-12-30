import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import {
  searchPublishedCatches,
  type Catch,
  type CatchFilters,
} from "../api/catches";
import { CatchCard } from "../components/CatchCard";
import { CatchMap } from "../components/CatchMap";
import { Navbar } from "../components/Navbar";
import { SearchFilters } from "../components/SearchFilters";
import { siteConfigs } from "../config/sites";

const INITIAL_FILTERS: CatchFilters = {
  search: "",
  years: [2025, 2026],
};

export function CatchListPage() {
  const { site } = useParams<{ site: string }>();
  const [catches, setCatches] = useState<Array<Omit<Catch, "published">>>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState(INITIAL_FILTERS.search);
  const [filters, setFilters] = useState(INITIAL_FILTERS);

  useEffect(() => {
    if (!site) {
      setError("Fiskeområdet mangler i adressen.");
      setIsLoading(false);
      return;
    }

    const currentSite = site;
    const controller = new AbortController();

    async function loadCatches() {
      try {
        setIsLoading(true);
        setError(null);
        const result = await searchPublishedCatches(
          currentSite,
          filters,
          controller.signal,
        );
        setCatches(result.sort((a, b) => b.weight - a.weight));
      } catch (caughtError) {
        if (caughtError instanceof DOMException && caughtError.name === "AbortError") {
          return;
        }

        const message =
          caughtError instanceof Error
            ? caughtError.message
            : "En ukjent feil oppstod.";
        setError(message);
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    void loadCatches();

    return () => controller.abort();
  }, [filters, site]);

  const averageWeight = useMemo(() => {
    if (catches.length === 0) {
      return null;
    }

    const total = catches.reduce((sum, item) => sum + item.weight, 0);
    return total / catches.length;
  }, [catches]);

  function toggleYear(year: number) {
    setFilters((current) => ({
      search: query,
      years: current.years.includes(year)
        ? current.years.filter((item) => item !== year)
        : [...current.years, year],
    }));
  }

  if (!site) {
    return <main role="alert">Fiskeområdet mangler i adressen.</main>;
  }

  const mapConfig = siteConfigs[site];

  if (!mapConfig) {
    return <main role="alert">Fant ikke kartkonfigurasjon for {site}.</main>;
  }

  return (
    <>
      <Navbar site={site} />
      <CatchMap config={mapConfig} />
      <SearchFilters
        onQueryChange={setQuery}
        onSearch={() => setFilters((current) => ({ ...current, search: query }))}
        onYearToggle={toggleYear}
        query={query}
        selectedYears={filters.years}
      />

      <p className="averageWeight">
        {averageWeight === null
          ? "Snittvekt: —"
          : `Snittvekt: ${averageWeight.toFixed(2)}kg`}
      </p>

      {isLoading && <p className="statusMessage">Laster fangster…</p>}
      {error && (
        <p className="statusMessage" role="alert">
          {error}
        </p>
      )}
      {!isLoading && !error && catches.length === 0 && (
        <p className="statusMessage">Ingen resultat</p>
      )}

      {!isLoading && !error && catches.length > 0 && (
        <section id="cardList" aria-label="Fangster">
          {catches.map((item) => (
            <CatchCard item={item} key={item.id} />
          ))}
        </section>
      )}
    </>
  );
}
