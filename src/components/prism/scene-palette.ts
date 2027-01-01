/** Colours of the 3D hardware. The page chrome uses the design tokens in styles.css. */
export const SCENE = {
  room: "#17232f",
  skyMid: "#0c141e",
  skyZenith: "#04070b",
  skyGlow: "#0d1a22",
  floor: "#111a20",
  slab: "#16232a",
  silk: "#c9d6d8",
  silkDim: "#7f9299",
  gold: "#c2a47b",
  goldBright: "#e2c794",
  package: "#1d2530",
  die: "#56616b",
  plate: "#121820",
  steel: "#8a96a2",
  gunmetal: "#2e3742",
  rubber: "#0c1014",
  mint: "#58e0b0",
  red: "#ff6b62",
  amber: "#ffc266",
  blue: "#6cc4ff",
  white: "#eef6f7",
  screen: "#0b1118",
} as const;

export const SANS = '"Instrument Sans", "Helvetica Neue", Arial, sans-serif';
export const MONO = '"IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace';

/** Canvas text falls back silently when a web font is not loaded yet, so wait for the faces first. */
export async function loadSceneFonts() {
  if (typeof document === "undefined" || !document.fonts) return;
  const faces = [`600 32px ${SANS}`, `500 32px ${SANS}`, `500 32px ${MONO}`, `600 32px ${MONO}`];
  await Promise.race([
    Promise.all(faces.map((face) => document.fonts.load(face))).catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 2500)),
  ]);
}
