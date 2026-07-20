/**
 * Categorical accent colors for summary tiles.
 *
 * Deliberately separate from `constants/theme.ts`: those tokens are *semantic*
 * (this is a danger, this is a surface), whereas these are *categorical* — they
 * distinguish one bucket from the next and carry no meaning of their own. Mixing
 * the two is how "warning orange" ends up meaning "the accommodation category".
 *
 * Each entry pairs a tinted fill with an ink dark enough to read on it, in both
 * schemes. The dark-scheme fills are desaturated near-blacks rather than the
 * same pastels dimmed, because a pastel at full chroma on a black canvas glows.
 */

export interface Accent {
  /** Tile background. */
  fill: string;
  /** Number and icon color on that fill. */
  ink: string;
  /** Background of the small icon chip sitting on the tile. */
  chip: string;
}

export const ACCENTS_LIGHT: readonly Accent[] = [
  { fill: "#DFF3EF", ink: "#0B7268", chip: "#FFFFFF" },
  { fill: "#EFE9FC", ink: "#5B3FC4", chip: "#FFFFFF" },
  { fill: "#FDEBD8", ink: "#B45A09", chip: "#FFFFFF" },
  { fill: "#FCE4EC", ink: "#B1245C", chip: "#FFFFFF" },
];

export const ACCENTS_DARK: readonly Accent[] = [
  { fill: "#0E2320", ink: "#4FD8C6", chip: "#16302C" },
  { fill: "#1A1630", ink: "#A992FF", chip: "#241F3E" },
  { fill: "#2A1B0C", ink: "#F0A855", chip: "#38260F" },
  { fill: "#2A1220", ink: "#FF87B0", chip: "#38192B" },
];

export function accents(scheme: "light" | "dark"): readonly Accent[] {
  return scheme === "dark" ? ACCENTS_DARK : ACCENTS_LIGHT;
}

/**
 * Hero header gradient — the deep band behind the greeting.
 *
 * Stays on-brand: a near-black ink wash, matching the web artifact's black
 * canvas, so the brand yellow remains the only accent. (An earlier revision
 * used an indigo pair copied from a reference screenshot; that changed the
 * product's brand colour, which was never the intent.)
 */
export const HERO_GRADIENT = {
  light: ["#1C1C1A", "#2E2E2A"] as const,
  dark: ["#000000", "#141414"] as const,
};
