import {
  Browser,
  latLngBounds,
  Marker as LeafletMarker,
  type LatLngBounds,
  type LatLngExpression,
  type Map as LeafletMap,
} from "leaflet";
import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import {
  MapContainer,
  Marker,
  Rectangle,
  TileLayer,
  useMap,
  useMapEvents,
  ZoomControl,
} from "react-leaflet";
import type { Position, SharedCatch } from "../../api/sharedCatches";
import type { Area, Coordinates } from "../../api/spaces";
import { getView, saveView } from "./lastView";
import { addCatchMarkers, HIDDEN_PIN, PIN, type CatchMarkers } from "./markers";

// Room for a pin at the edge of what can be seen.
const EDGE = 32;
const NORWAY = latLngBounds([57.9, 4.5], [71.3, 31.2]);

const toPoint = (position: Position): LatLngExpression => [
  position.latitude,
  position.longitude,
];

export function getAreaBounds(area: Area) {
  return latLngBounds(area.southwest, area.northeast);
}

// The vald's area, or else the catches, or else the whole country.
export function getStartBounds(area: Area | null, positions: Position[]) {
  if (area) return getAreaBounds(area);
  return positions.length > 0
    ? latLngBounds(positions.map((position) => toPoint(position) as [number, number]))
    : NORWAY;
}

function BaseMap({
  bounds,
  area,
  children,
  label,
  mapRef,
  isFixed = false,
  isFullScreen = false,
}: {
  bounds: LatLngBounds;
  area: Area | null;
  children: ReactNode;
  label: string;
  mapRef?: Ref<LeafletMap>;
  isFixed?: boolean; // Only to look at, so a finger on it scrolls the page
  isFullScreen?: boolean;
}) {
  return (
    <div aria-label={label} className="mapBox" role="group">
      <MapContainer
        bounds={bounds}
        boundsOptions={{ maxZoom: 15, padding: [36, 36] }}
        dragging={!(isFixed && Browser.mobile)}
        // Text lies over a map that fills the screen, so it needs more room to
        // bring the edge of the area out from under it.
        maxBounds={
          area ? getAreaBounds(area).pad(isFullScreen ? 8 : 0.5) : undefined
        }
        ref={mapRef}
        // The wheel scrolls the page past a small map. It has zoom buttons.
        scrollWheelZoom={isFullScreen}
        zoomControl={false}
        zoomSnap={0.5}
      >
        <ZoomControl
          position={isFullScreen ? "bottomright" : "topleft"}
          zoomInTitle="Zoom inn"
          zoomOutTitle="Zoom ut"
        />
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          maxZoom={19}
          // OpenStreetMap asks which site the map is on. It gets no more than
          // that: never the address of the page.
          referrerPolicy="strict-origin"
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {children}
      </MapContainer>
    </div>
  );
}

function Catches({
  catches,
  selected,
  onSelect,
}: {
  catches: SharedCatch[];
  selected: number[];
  onSelect: (ids: number[]) => void;
}) {
  const map = useMap();
  const select = useRef(onSelect);
  select.current = onSelect;
  const markers = useRef<CatchMarkers | null>(null);

  useEffect(() => {
    const added = addCatchMarkers(map, catches, (ids) => select.current(ids));
    markers.current = added;
    return added.remove;
  }, [catches, map]);
  useEffect(() => markers.current?.select(selected), [catches, selected]);

  return null;
}

// How much of the map lies under the menu and the text, in pixels.
export type Insets = { top: number; left: number; bottom: number };

// Moves the map once, when there is something to show. After that it stays
// where the person has put it, also when they come back to the page.
function StartView({
  bounds,
  getInsets,
  isReady,
  slug,
}: {
  bounds: LatLngBounds;
  getInsets: () => Insets;
  isReady: boolean;
  slug: string;
}) {
  const map = useMap();
  const isDone = useRef(false);
  useEffect(() => {
    if (!isReady || isDone.current) return;
    isDone.current = true;
    const { center, zoom } = getView(slug);
    if (center) {
      map.setView(center, zoom, { animate: false });
      return;
    }
    const { top, left, bottom } = getInsets();
    map.fitBounds(bounds, {
      animate: false,
      maxZoom: 15,
      paddingBottomRight: [36, bottom + 36],
      paddingTopLeft: [left + 36, top + 36],
    });
  }, [bounds, getInsets, isReady, map, slug]);
  useMapEvents({
    moveend: () => {
      if (!isDone.current) return;
      const { lat, lng } = map.getCenter();
      saveView(slug, { center: [lat, lng], zoom: map.getZoom() });
    },
  });
  return null;
}

// Moves the map when the chosen catch is outside it or under the text.
function KeepInView({
  getInsets,
  position,
}: {
  getInsets: () => Insets;
  position: Position | null;
}) {
  const map = useMap();
  useEffect(() => {
    if (!position) return;
    const { top, left, bottom } = getInsets();
    const size = map.getSize();
    const point = map.latLngToContainerPoint(toPoint(position));
    const isClear =
      point.x > left + EDGE &&
      point.x < size.x - EDGE &&
      point.y > top + EDGE &&
      point.y < size.y - bottom - EDGE;
    if (isClear) return;
    map.panBy(
      [point.x - (left + size.x) / 2, point.y - (top + size.y - bottom) / 2],
      {
        animate: !matchMedia("(prefers-reduced-motion: reduce)").matches,
      },
    );
  }, [getInsets, map, position]);
  return null;
}

export function CatchesMap({
  area,
  catches,
  getInsets,
  selected,
  slug,
  onSelect,
}: {
  area: Area | null;
  catches: SharedCatch[];
  getInsets: () => Insets;
  selected?: SharedCatch;
  slug: string;
  onSelect: (ids: number[]) => void;
}) {
  const selectedId = selected?.id;
  const selectedIds = useMemo(
    () => (selectedId === undefined ? [] : [selectedId]),
    [selectedId],
  );
  const bounds = useMemo(
    () =>
      getStartBounds(
        area,
        catches.flatMap((item) => item.position ?? []),
      ),
    [area, catches],
  );
  return (
    <BaseMap
      area={area}
      bounds={bounds}
      isFullScreen
      label="Kart over fangster"
    >
      <StartView
        bounds={bounds}
        getInsets={getInsets}
        isReady={Boolean(area) || catches.length > 0}
        slug={slug}
      />
      <KeepInView getInsets={getInsets} position={selected?.position ?? null} />
      <Catches catches={catches} onSelect={onSelect} selected={selectedIds} />
    </BaseMap>
  );
}

export function PositionMap({
  isHidden,
  position,
}: {
  isHidden: boolean;
  position: Position;
}) {
  const point = toPoint(position) as [number, number];
  return (
    <BaseMap
      area={null}
      bounds={latLngBounds(point, point)}
      isFixed
      label="Kart som viser hvor fangsten ble tatt"
    >
      <Marker
        icon={isHidden ? HIDDEN_PIN : PIN}
        interactive={false}
        keyboard={false}
        position={point}
      />
    </BaseMap>
  );
}

// A little inside what the person sees, so the frame itself is visible.
function getVisibleArea(map: LeafletMap): Area {
  const bounds = map.getBounds().pad(-0.05);
  const toCorner = ({ lat, lng }: { lat: number; lng: number }): Coordinates => [
    lat,
    lng,
  ];
  return {
    southwest: toCorner(bounds.getSouthWest()),
    northeast: toCorner(bounds.getNorthEast()),
  };
}

// Where a vald's map starts. The area is what is on the screen when the button
// is pressed, so it can be set with one thumb or only the keyboard.
export function AreaMap({
  area,
  positions,
  onChange,
}: {
  area: Area | null;
  positions: Position[];
  onChange: (area: Area | null) => void;
}) {
  const map = useRef<LeafletMap>(null);
  // Only where the map starts. It must not move when the area is chosen.
  const [bounds] = useState(() => getStartBounds(area, positions));
  return (
    <div className="stack">
      <BaseMap
        area={null}
        bounds={bounds}
        label="Kart for å velge området"
        mapRef={map}
      >
        {area && (
          <Rectangle
            bounds={getAreaBounds(area)}
            interactive={false}
            className="areaFrame"
          />
        )}
      </BaseMap>
      <div className={area ? "buttons" : "stack"}>
        <button
          className="button secondary"
          onClick={() => map.current && onChange(getVisibleArea(map.current))}
          type="button"
        >
          Bruk dette utsnittet
        </button>
        {area && (
          <button
            className="button danger"
            onClick={() => onChange(null)}
            type="button"
          >
            Fjern området
          </button>
        )}
      </div>
    </div>
  );
}

function PickOnTap({ onPick }: { onPick: (position: Position) => void }) {
  useMapEvents({
    click: ({ latlng }) =>
      onPick({ latitude: latlng.lat, longitude: latlng.wrap().lng }),
  });
  return null;
}

// Shows a position that came from the phone and not from a tap on the map.
function Follow({ position }: { position: Position | null }) {
  const map = useMap();
  useEffect(() => {
    if (position && !map.getBounds().contains(toPoint(position) as [number, number])) {
      map.setView(toPoint(position), Math.max(map.getZoom(), 15), {
        animate: false,
      });
    }
  }, [map, position]);
  return null;
}

export function PickerMap({
  area,
  bounds,
  position,
  onPick,
}: {
  area: Area | null;
  bounds: LatLngBounds;
  position: Position | null;
  onPick: (position: Position) => void;
}) {
  return (
    <BaseMap
      area={area}
      bounds={bounds}
      label="Velg på kartet hvor fangsten ble tatt"
    >
      <PickOnTap onPick={onPick} />
      <Follow position={position} />
      {position && (
        <Marker
          alt="Stedet du har valgt. Dra for å flytte."
          draggable
          eventHandlers={{
            dragend: ({ target }) => {
              const { lat, lng } = (target as LeafletMarker).getLatLng();
              onPick({ latitude: lat, longitude: lng });
            },
          }}
          icon={PIN}
          position={toPoint(position)}
        />
      )}
    </BaseMap>
  );
}
