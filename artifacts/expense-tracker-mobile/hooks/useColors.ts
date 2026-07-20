import { palettes, radii, spacing, elevation } from "@/constants/theme";
import { useTheme } from "@/theme/ThemeProvider";

/**
 * Design tokens for the active color scheme.
 *
 * The returned object is deliberately *flat*: every palette color spread at the
 * top level, alongside scheme-independent values. Screens consume it through a
 * `styles(colors)` factory, and keeping the shape flat is what let both schemes
 * land without touching those factories.
 *
 * The scheme comes from `ThemeProvider` (user preference, falling back to the
 * OS setting) rather than `useColorScheme()` directly, so an explicit
 * light/dark choice in Settings overrides the system.
 */
export function useColors() {
  const { scheme } = useTheme();
  const palette = palettes[scheme];
  return {
    ...palette,
    /** Which scheme is live — for the rare component that must branch on it. */
    scheme,
    radius: radii.md,
    radiusCard: radii.lg,
    radiusInput: radii.md,
    radii,
    spacing,
    /** `elevation(level)` pre-bound to this scheme's shadow color. */
    elevation: (level: 0 | 1 | 2 | 3) => elevation(level, palette.shadow),
  };
}

export type Colors = ReturnType<typeof useColors>;
