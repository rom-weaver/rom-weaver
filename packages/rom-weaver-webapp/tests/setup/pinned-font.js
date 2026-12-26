// `system-ui` resolves to a different font on each machine, which moves layout.
// Browser tests MUST measure the same glyph widths everywhere.
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/dejavu-sans/latin-400.css";
import "@fontsource/dejavu-sans/latin-700.css";

const PINNED_FONT = "Inter";
/** Wider than Inter, to catch layouts that only fit narrow labels. */
export const WIDE_FONT = "DejaVu Sans";

const loadFont = async (family) => {
  const weights = family === WIDE_FONT ? [400, 700] : [400, 500, 600, 700];
  const loaded = await Promise.all(weights.map((weight) => document.fonts.load(`${weight} 16px "${family}"`)));
  if (loaded.some((faces) => faces.length === 0)) throw new Error(`Test font "${family}" did not load`);
};

/** Draws the app in a bundled test font; with no argument, restores the pinned one. */
export const setAppFont = async (family = PINNED_FONT) => {
  await loadFont(family);
  document.documentElement.style.setProperty("--font", `"${family}", sans-serif`, "important");
};

await setAppFont();
