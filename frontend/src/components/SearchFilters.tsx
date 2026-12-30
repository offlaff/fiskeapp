const YEARS = [2024, 2025, 2026];

type SearchFiltersProps = {
  query: string;
  selectedYears: number[];
  onQueryChange: (query: string) => void;
  onSearch: () => void;
  onYearToggle: (year: number) => void;
};

export function SearchFilters({
  query,
  selectedYears,
  onQueryChange,
  onSearch,
  onYearToggle,
}: SearchFiltersProps) {
  return (
    <form
      className="filter-bar-container"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch();
      }}
    >
      <div className="searchContainer">
        <input
          aria-label="Søk etter navn"
          className="form-control rounded"
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Søk etter navn"
          type="search"
          value={query}
        />
        <button className="btn btn-app" type="submit">
          Søk
        </button>
      </div>

      <fieldset className="filters">
        <legend className="visually-hidden">Velg år</legend>
        {YEARS.map((year) => (
          <div key={year}>
            <input
              checked={selectedYears.includes(year)}
              id={`input-${year}`}
              onChange={() => onYearToggle(year)}
              type="checkbox"
            />
            <label htmlFor={`input-${year}`}>{year}</label>
          </div>
        ))}
      </fieldset>
    </form>
  );
}
