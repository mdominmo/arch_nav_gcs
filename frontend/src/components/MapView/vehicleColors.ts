// Categorical palette for per-vehicle route lines/ordinal badges, from this
// repo's dataviz skill reference palette (validated: worst adjacent CVD
// ΔE 24.2 light / 10.3 dark, both clear the ≥12 target - see the skill's
// references/palette.md, "Categorical palette"). Fixed slot order, not
// generated - color follows the vehicle_id, never its position in a list.
//
// 8 slots is the validated set. Beyond 8 simultaneously-routed vehicles in
// one proposal, colors wrap (modulo) rather than folding into "Other" -
// acceptable here because ordinal badges + the vehicle_id legend already
// disambiguate identity, color is a convenience cue, not the only one.
const LIGHT_PALETTE = [
  "#2a78d6", // blue
  "#1baf7a", // aqua
  "#eda100", // yellow
  "#008300", // green
  "#4a3aa7", // violet
  "#e34948", // red
  "#e87ba4", // magenta
  "#eb6834", // orange
] as const;

const DARK_PALETTE = [
  "#3987e5", // blue
  "#199e70", // aqua
  "#c98500", // yellow
  "#008300", // green
  "#9085e9", // violet
  "#e66767", // red
  "#d55181", // magenta
  "#d95926", // orange
] as const;

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export function colorForVehicle(vehicleId: string, theme: "light" | "dark"): string {
  const palette = theme === "dark" ? DARK_PALETTE : LIGHT_PALETTE;
  return palette[hashString(vehicleId) % palette.length];
}
