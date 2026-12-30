export type Coordinates = [latitude: number, longitude: number];

export type SiteMapConfig = {
  center: Coordinates;
  southwest: Coordinates;
  northeast: Coordinates;
  zoom: number;
};

export const siteConfigs: Partial<Record<string, SiteMapConfig>> = {
  kvaestad: {
    center: [59.456599116158394, 6.3862352690536195],
    southwest: [59.451664, 6.360802],
    northeast: [59.462346, 6.40663],
    zoom: 15.5,
  },
};
