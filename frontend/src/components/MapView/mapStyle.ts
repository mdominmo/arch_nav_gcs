import type { StyleSpecification } from "maplibre-gl";

// Minimal no-API-key raster style (OpenStreetMap tiles) so the PoC runs
// without provisioning a vector-tile API key. Swap for a vector style
// (e.g. MapLibre demo tiles, or a self-hosted style) when one is available.
export const osmRasterStyle: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: "&copy; OpenStreetMap contributors",
    },
  },
  layers: [
    {
      id: "osm",
      type: "raster",
      source: "osm",
    },
  ],
};
