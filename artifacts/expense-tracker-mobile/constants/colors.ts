import { palettes, radii } from "@/constants/theme";

/**
 * Back-compat shim over `constants/theme.ts`.
 *
 * The scaffold's original shape was `{ light, radius, radiusCard, radiusInput }`
 * with the *dark* values living under the `light` key (the app was dark-only).
 * Both schemes now exist for real, so `light` and `dark` mean what they say —
 * but the radius aliases stay because ~29 `styles(colors)` factories read them.
 *
 * New code should import from `@/constants/theme` directly.
 */
const colors = {
  light: palettes.light,
  dark: palettes.dark,
  radius: radii.md,
  radiusCard: radii.lg,
  radiusInput: radii.md,
};

export default colors;
