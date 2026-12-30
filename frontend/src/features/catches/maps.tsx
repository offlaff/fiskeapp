import {
  latLngBounds,
  Marker as LeafletMarker,
  type LatLngBounds,
  type LatLngExpression,
} from "leaflet";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import {
  MapContainer,
  Marker,
  TileLayer,
  useMap,
  useMapEvents,
} from "react-leaflet";
import type { Position, SharedCatch } from "../../api/sharedCatches";
import type { Area } from "../../api/spaces";
import { addCatchMarkers, HIDDEN_PIN, PIN, type CatchMarkers } from "./markers";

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
}: {
  bounds: LatLngBounds;
  area: Area | null;
  children: ReactNode;
  label: string;
}) {
  return (
    <div aria-label={label} className="mapBox" role="group">
      <MapContainer
        bounds={bounds}
        boundsOptions={{ maxZoom: 15, padding: [36, 36] }}
        maxBounds={area ? getAreaBounds(area).pad(0.5) : undefined}
        zoomSnap={0.5}
      >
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
  useMapEvents({ click: () => select.current([]) });

  return null;
}

// Moves the map once, when there is something to show. After that it stays
// where the person has put it.
function FitOnce({ bounds, isReady }: { bounds: LatLngBounds; isReady: boolean }) {
  const map = useMap();
  const isDone = useRef(false);
  useEffect(() => {
    if (!isReady || isDone.current) return;
    isDone.current = true;
    map.fitBounds(bounds, { animate: false, maxZoom: 15, padding: [36, 36] });
  }, [bounds, isReady, map]);
  return null;
}

export function CatchesMap({
  area,
  catches,
  selected,
  onSelect,
}: {
  area: Area | null;
  catches: SharedCatch[];
  selected: number[];
  onSelect: (ids: number[]) => void;
}) {
  const bounds = useMemo(
    () =>
      getStartBounds(
        area,
        catches.flatMap((item) => item.position ?? []),
      ),
    [area, catches],
  );
  return (
    <BaseMap area={area} bounds={bounds} label="Kart over fangster">
      <FitOnce bounds={bounds} isReady={catches.length > 0} />
      <Catches catches={catches} onSelect={onSelect} selected={selected} />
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
