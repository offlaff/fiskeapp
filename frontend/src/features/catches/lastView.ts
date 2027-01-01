// Where the person was on each map, so that going back from a catch does not
// start over. Only kept while the app is open.
export type SpaceView = {
  query: string; // The filters and the order
  id?: number; // The catch that was shown
  center?: [latitude: number, longitude: number];
  zoom?: number;
};

const views = new Map<string, SpaceView>();

export const getView = (slug: string): SpaceView =>
  views.get(slug) ?? { query: "" };

export function saveView(slug: string, changes: Partial<SpaceView>) {
  views.set(slug, { ...getView(slug), ...changes });
}

// Back to the map with this catch showing. The filters are only kept when it
// was opened from there, because they may leave out any other catch.
export function getMapPath(slug: string, id: number) {
  const { id: shownId, query } = getView(slug);
  const path = `/app/sted/${slug}`;
  return shownId === id && query ? `${path}?${query}` : path;
}
