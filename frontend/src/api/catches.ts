export type Catch = {
  id: number;
  name: string | null; // Missing when the person has deleted their account.
  weight: number;
  length: number;
  bait: "wobbler" | "sluk" | "flue";
  date: string;
  latitude: number;
  longitude: number;
  image: string | null;
  baitInfo: string | null;
  published: boolean;
  speciesId: number | null;
  speciesName?: string | null;
};

type CatchApiResponse = Omit<Catch, "published"> & {
  published: 0 | 1;
};

type SearchApiResponse = {
  results: Array<Omit<Catch, "published"> & { speciesName: string | null }>;
  totalResults: number;
};

export type CatchFilters = {
  search: string;
  years: number[];
};

export async function getPublishedCatches(site: string): Promise<Catch[]> {
  const response = await fetch(`/api/s/${encodeURIComponent(site)}/pins`);

  if (!response.ok) {
    throw new Error(`Could not load catches (${response.status})`);
  }

  const catches = (await response.json()) as CatchApiResponse[];

  return catches.map((item) => ({
    ...item,
    published: item.published === 1,
  }));
}

export async function searchPublishedCatches(
  site: string,
  filters: CatchFilters,
  signal?: AbortSignal,
): Promise<Array<Omit<Catch, "published">>> {
  const response = await fetch(
    `/api/s/${encodeURIComponent(site)}/pins/search`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        search: filters.search,
        year: filters.years,
      }),
      signal,
    },
  );

  if (!response.ok) {
    throw new Error(`Could not search catches (${response.status})`);
  }

  const data = (await response.json()) as SearchApiResponse;
  return data.results;
}
