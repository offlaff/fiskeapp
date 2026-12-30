import {
  divIcon,
  Marker,
  type LatLngBounds,
  type LatLngExpression,
  type Layer,
  type LeafletMouseEvent,
  type Map as LeafletMap,
} from "leaflet";
import { MarkerClusterGroup } from "leaflet.markercluster";
import type { SharedCatch } from "../../api/sharedCatches";
import { getSummary, getTitle } from "./text";

const CLUSTER_RADIUS = 56;
// Catches closer than this are at the same spot. Zooming in would not help.
const SAME_SPOT_METRES = 25;
// A cluster grows a little for each of these numbers of catches.
const CLUSTER_STEPS = [10, 50, 200];
const CLUSTER_SIZE = 44;
const CLUSTER_STEP = 8;

// The types of this version are written for Leaflet 2, so these are the parts
// that are used, as they are in Leaflet 1.
type Cluster = Marker & {
  getAllChildMarkers(): Marker[];
  getChildCount(): number;
  getBounds(): LatLngBounds;
  zoomToBounds(options: { padding: [number, number] }): void;
};
type ClusterGroup = Layer & {
  addLayers(markers: Marker[]): void;
  refreshClusters(): void;
};

// Drawn here, so that it takes its colours from the style sheet. The icon is
// wider than the drawing, to be easy to hit with a thumb.
const DROP = "M20 47C10 34 4 27 4 18a16 16 0 0 1 32 0c0 9-6 16-16 29z";
const FISH =
  '<path class="fish" d="M10 18c3.500-5 10-6 14-2l5-3.500v11L24 20c-4 4-10.500 3-14-2z"/>';
const LOCK =
  '<path class="fish" d="M13 17h14v9H13z"/><path class="shackle" d="M16 17v-3a4 4 0 0 1 8 0v3"/>';

function createPin(className: string, symbol: string, scale = 1) {
  return divIcon({
    className: `pin ${className}`,
    html: `<svg aria-hidden="true" viewBox="0 0 40 49"><path class="drop" d="${DROP}"/>${symbol}</svg>`,
    iconAnchor: [22 * scale, 47 * 1.1 * scale],
    iconSize: [44 * scale, 54 * scale],
  });
}

export const PIN = createPin("", FISH);
// Only shown to those who may see the hidden place.
export const HIDDEN_PIN = createPin("", LOCK);
const PINS = {
  exact: { normal: PIN, selected: createPin("isSelected", FISH, 1.25) },
  hidden: {
    normal: HIDDEN_PIN,
    selected: createPin("isSelected", LOCK, 1.25),
  },
};

function getClusterSize(count: number) {
  const steps = CLUSTER_STEPS.filter((step) => count >= step).length;
  return CLUSTER_SIZE + steps * CLUSTER_STEP;
}

export type CatchMarkers = {
  select: (ids: number[]) => void;
  remove: () => void;
};

// Puts the catches on the map. onSelect gets one catch from a pin, or several
// from a cluster where they are all at the same spot.
export function addCatchMarkers(
  map: LeafletMap,
  catches: SharedCatch[],
  onSelect: (ids: number[]) => void,
): CatchMarkers {
  let selected = new Set<number>();
  const ids = new Map<Marker, number>();
  const markers = new Map<number, { marker: Marker; isHidden: boolean }>();
  const getIds = (cluster: Cluster) =>
    cluster.getAllChildMarkers().flatMap((marker) => ids.get(marker) ?? []);

  const group = new MarkerClusterGroup({
    clusterLabel: (cluster) => `${cluster.getChildCount()} fangster`,
    iconCreateFunction: (cluster) => {
      const count = cluster.getChildCount();
      const size = getClusterSize(count);
      const isSelected = getIds(cluster as unknown as Cluster).some((id) =>
        selected.has(id),
      );
      return divIcon({
        className: `cluster${isSelected ? " isSelected" : ""}`,
        html: String(count),
        iconSize: [size, size],
      });
    },
    maxClusterRadius: CLUSTER_RADIUS,
    showCoverageOnHover: false,
    spiderfyOnMaxZoom: false,
    zoomToBoundsOnClick: false,
  }) as unknown as ClusterGroup;

  group.on("clusterclick", (event) => {
    const cluster = (event as LeafletMouseEvent).propagatedFrom as Cluster;
    const bounds = cluster.getBounds();
    const width = map.distance(bounds.getSouthWest(), bounds.getNorthEast());
    if (width < SAME_SPOT_METRES || map.getZoom() >= map.getMaxZoom()) {
      onSelect(getIds(cluster));
    } else {
      cluster.zoomToBounds({ padding: [40, 40] });
    }
  });

  for (const item of catches) {
    if (!item.position) continue;
    const point: LatLngExpression = [
      item.position.latitude,
      item.position.longitude,
    ];
    const isHidden = item.location === "hidden";
    const marker = new Marker(point, {
      icon: PINS[isHidden ? "hidden" : "exact"].normal,
      riseOnHover: true,
      title: `${getTitle(item)}. ${getSummary(item)}${isHidden ? ". Skjult sted" : ""}`,
    });
    marker.on("click", () => onSelect([item.id]));
    ids.set(marker, item.id);
    markers.set(item.id, { marker, isHidden });
  }
  group.addLayers([...ids.keys()]);
  map.addLayer(group);

  return {
    select(next) {
      const changed = new Set([...selected, ...next]);
      selected = new Set(next);
      for (const id of changed) {
        const found = markers.get(id);
        if (!found) continue;
        const isSelected = selected.has(id);
        found.marker.setIcon(
          PINS[found.isHidden ? "hidden" : "exact"][
            isSelected ? "selected" : "normal"
          ],
        );
        found.marker.setZIndexOffset(isSelected ? 1000 : 0);
      }
      group.refreshClusters();
    },
    remove: () => {
      map.removeLayer(group);
    },
  };
}
