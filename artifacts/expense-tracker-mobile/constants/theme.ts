/**
 * The single source of truth for the mobile app's visual language.
 *
 * Colors are brand-matched to the web artifact's `src/index.css` so the two
 * clients read as one product: electric yellow `#E8FF00` on a near-black
 * canvas in dark mode. Unlike the web app — which is dark-only — mobile ships
 * both schemes, because a phone gets used outdoors where a black canvas is
 * unreadable in sunlight.
 *
 * ## The `primary` / `primaryText` split
 *
 * `#E8FF00` is a *fill* color, not an ink. It has ~19:1 contrast against black
 * text sitting on top of it, and ~1.2:1 against a white background — so it
 * works everywhere as a filled surface and nowhere as text in light mode.
 * That's why there are two tokens:
 *
 * - `primary` — the fill. Always the brand yellow, both schemes. Pair with
 *   `primaryForeground` (black) for the label on top.
 * - `primaryText` — the ink for accent-colored text, icons, and hairline
 *   borders. Yellow in dark mode, a dark olive in light mode.
 *
 * Reaching for `primary` as a `color:` will silently vanish in light mode.
 * Use `primaryText`.
 */

/** Brand yellow. Identical in both schemes — it is what makes the app the app. */
const BRAND = "#E8FF00";

/**
 * Light-mode ink derived from the brand hue. Pure `BRAND` fails contrast as
 * text, so this darkens it to ~8.7:1 on the light background while staying
 * recognizably the same yellow-green family.
 */
const BRAND_INK = "#4F5D00";

const dark = {
  /** App canvas, behind everything. */
  background: "#000000",
  /** Raised chrome that sits on the canvas: headers, tab bars, sheet backdrops. */
  surface: "#0A0A0A",
  /** Content containers. */
  card: "#121212",
  cardForeground: "#FFFFFF",

  foreground: "#FFFFFF",
  /** Legacy alias for `foreground`, kept because most screens read `colors.text`. */
  text: "#FFFFFF",

  secondary: "#1F1F1F",
  secondaryForeground: "#FFFFFF",
  muted: "#1F1F1F",
  mutedForeground: "#A0A0A0",
  /** One step brighter than `mutedForeground`, for secondary content that still matters. */
  subtleForeground: "#C7C7C7",

  accent: "#242424",
  accentForeground: BRAND,

  primary: BRAND,
  primaryForeground: "#000000",
  primaryText: BRAND,
  /** Tinted fill for selected chips and highlighted rows — brand at low opacity, flattened. */
  primarySoft: "#262B00",
  /**
   * Quiet brand-tinted border. Sits between `border` and `primaryText` in
   * strength — for outlining a `primarySoft` surface, where a full-ink border
   * would shout and `border` would disappear.
   */
  primaryBorder: "#4A5400",
  /** Legacy alias for `primaryText`, used for tab-bar and icon tints. */
  tint: BRAND,

  destructive: "#D81C1C",
  destructiveForeground: "#FFFFFF",
  destructiveText: "#FF5F5F",
  destructiveSoft: "#2A0D0D",

  success: "#00F07E",
  successForeground: "#000000",
  successText: "#34F79B",
  successSoft: "#062A16",

  warning: "#FF8019",
  warningForeground: "#000000",
  warningText: "#FFA04D",
  warningSoft: "#2A1607",

  info: "#2563EB",
  infoForeground: "#FFFFFF",
  infoText: "#6AA8FF",
  infoSoft: "#0C1A33",

  border: "#292929",
  /** Hairline dividers inside a card, one step quieter than `border`. */
  separator: "#1F1F1F",
  input: "#2E2E2E",
  ring: BRAND,

  /** Scrim behind modals and sheets. */
  overlay: "rgba(0, 0, 0, 0.72)",
  /** Skeleton loading bones. */
  skeleton: "#1A1A1A",
  shadow: "#000000",

  /**
   * Trip status colors, keyed to the DRAFT→ACTIVE→SUBMITTED→APPROVED→CLEARED
   * flow. These render as ink (status labels, timeline dots) on `card` and
   * `background`, never as fills — so they track the `*Text` ramp, not the
   * `*` fill ramp, and are contrast-tested as ink.
   */
  statusDraft: "#A0A0A0",
  statusActive: "#6AA8FF",
  statusSubmitted: "#FFA04D",
  statusApproved: "#34F79B",
  statusRejected: "#FF5F5F",
  statusCleared: BRAND,
};

/**
 * Light scheme. Not a naive inversion — the canvas is a warm off-white so that
 * pure-white cards still read as raised, mirroring how the dark scheme layers
 * `#121212` cards over a `#000000` canvas.
 */
const light: typeof dark = {
  background: "#F7F7F5",
  surface: "#FFFFFF",
  card: "#FFFFFF",
  cardForeground: "#0A0A0A",

  foreground: "#0A0A0A",
  text: "#0A0A0A",

  secondary: "#F0F0EE",
  secondaryForeground: "#0A0A0A",
  muted: "#F0F0EE",
  mutedForeground: "#5C5C5C",
  subtleForeground: "#3D3D3D",

  accent: "#EDEDE8",
  accentForeground: BRAND_INK,

  primary: BRAND,
  primaryForeground: "#000000",
  primaryText: BRAND_INK,
  primarySoft: "#F4FFB8",
  primaryBorder: "#C8D96B",
  tint: BRAND_INK,

  destructive: "#D91616",
  destructiveForeground: "#FFFFFF",
  destructiveText: "#C41111",
  destructiveSoft: "#FDECEC",

  success: "#0A8449",
  successForeground: "#FFFFFF",
  successText: "#07733F",
  successSoft: "#E6F8EF",

  warning: "#B35200",
  warningForeground: "#FFFFFF",
  warningText: "#B35200",
  warningSoft: "#FFF1E3",

  info: "#1D6FE0",
  infoForeground: "#FFFFFF",
  infoText: "#1A5FBF",
  infoSoft: "#E9F1FD",

  border: "#E2E2DD",
  separator: "#EDEDE8",
  input: "#D6D6D0",
  ring: BRAND_INK,

  overlay: "rgba(15, 15, 12, 0.45)",
  skeleton: "#EAEAE6",
  shadow: "#3A3A32",

  statusDraft: "#5C5C5C",
  statusActive: "#1A5FBF",
  statusSubmitted: "#B35200",
  statusApproved: "#07733F",
  statusRejected: "#C41111",
  statusCleared: BRAND_INK,
};

export const palettes = { light, dark };

export type ColorScheme = keyof typeof palettes;
export type Palette = typeof dark;

/**
 * 4pt spacing scale. Every gap, pad, and margin should come from here — the
 * pre-existing screens hardcode their own values, which is why nothing lines
 * up across screens.
 */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  "2xl": 24,
  "3xl": 32,
  "4xl": 40,
  "5xl": 56,
} as const;

/**
 * Corner radii. Softer than the web artifact's deliberately sharp 2–8px ladder:
 * touch targets read as friendlier when rounded, and the sharp corners were a
 * desktop-density choice that doesn't transfer to a phone.
 */
export const radii = {
  xs: 6,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  "2xl": 28,
  pill: 999,
} as const;

/**
 * Type ramp. Sizes are absolute px — React Native has no `rem`, so the web
 * app's 17px root-size bump is baked into these numbers rather than inherited.
 */
export const typography = {
  display: { fontSize: 32, lineHeight: 38, fontWeight: "700" },
  title1: { fontSize: 26, lineHeight: 32, fontWeight: "700" },
  title2: { fontSize: 22, lineHeight: 28, fontWeight: "600" },
  title3: { fontSize: 19, lineHeight: 25, fontWeight: "600" },
  body: { fontSize: 16, lineHeight: 23, fontWeight: "400" },
  bodyStrong: { fontSize: 16, lineHeight: 23, fontWeight: "600" },
  callout: { fontSize: 15, lineHeight: 21, fontWeight: "400" },
  subhead: { fontSize: 14, lineHeight: 20, fontWeight: "500" },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: "400" },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: "500" },
  micro: { fontSize: 11, lineHeight: 14, fontWeight: "600" },
} as const;

/**
 * Font families as loaded in `app/_layout.tsx`. Noto Sans Lao covers Latin too,
 * so it is the default face; Inter is reserved for numerics, where its tabular
 * figures keep currency columns aligned.
 */
export const fonts = {
  regular: "NotoSansLao_400Regular",
  medium: "NotoSansLao_500Medium",
  semibold: "NotoSansLao_600SemiBold",
  bold: "NotoSansLao_700Bold",
  numRegular: "Inter_400Regular",
  numMedium: "Inter_500Medium",
  numSemibold: "Inter_600SemiBold",
  numBold: "Inter_700Bold",
} as const;

/**
 * Elevation presets. Soft blurs rather than the web app's hard offset shadows —
 * hard shadows are a deliberate desktop aesthetic, but on a phone they read as
 * rendering artifacts. `elevation` is the Android counterpart of the iOS
 * shadow triple.
 */
export function elevation(level: 0 | 1 | 2 | 3, shadowColor: string) {
  if (level === 0) {
    return { shadowColor, shadowOpacity: 0, shadowRadius: 0, elevation: 0 };
  }
  const presets = {
    1: { offsetY: 1, radius: 3, opacity: 0.1, android: 2 },
    2: { offsetY: 4, radius: 10, opacity: 0.14, android: 5 },
    3: { offsetY: 10, radius: 24, opacity: 0.2, android: 12 },
  } as const;
  const p = presets[level];
  return {
    shadowColor,
    shadowOffset: { width: 0, height: p.offsetY },
    shadowOpacity: p.opacity,
    shadowRadius: p.radius,
    elevation: p.android,
  };
}

/**
 * Motion timings, in ms. Kept short — expense entry is a repetitive data-entry
 * task, and animation that delights once becomes friction on the fiftieth use.
 */
export const motion = {
  instant: 120,
  fast: 180,
  normal: 240,
  slow: 320,
  /** Spring config for press feedback and sheet entry. */
  spring: { damping: 18, stiffness: 220, mass: 0.6 },
} as const;

/** Minimum touch target, per both Apple HIG (44pt) and Material (48dp). */
export const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 } as const;
export const MIN_TOUCH_TARGET = 44;
