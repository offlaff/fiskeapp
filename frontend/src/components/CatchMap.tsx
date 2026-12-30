import type { LatLngBoundsExpression } from "leaflet";
import { MapContainer, TileLayer } from "react-leaflet";
import type { SiteMapConfig } from "../config/sites";

type CatchMapProps = {
  config: SiteMapConfig;
};

export function CatchMap({ config }: CatchMapProps) {
  const bounds: LatLngBoundsExpression = [config.southwest, config.northeast];

  return (
    <MapContainer
      boxZoom={false}
      center={config.center}
      className="catchMap"
      doubleClickZoom={false}
      keyboard={false}
      maxBounds={bounds}
      minZoom={14}
      zoom={config.zoom}
      zoomControl={false}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        maxZoom={19}
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
    </MapContainer>
  );
}
