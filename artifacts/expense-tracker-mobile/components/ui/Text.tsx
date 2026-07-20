import React from "react";
import { Text as RNText, type TextProps, type TextStyle } from "react-native";

import { fonts, typography } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";

type Variant = keyof typeof typography;
type Tone =
  | "default"
  | "muted"
  | "subtle"
  | "primary"
  | "success"
  | "warning"
  | "destructive"
  | "onPrimary";

export interface ThemedTextProps extends TextProps {
  /** Step on the type ramp. Defaults to `body`. */
  variant?: Variant;
  /** Semantic color role. Defaults to `default` (the foreground ink). */
  tone?: Tone;
  /**
   * Render with Inter's tabular figures instead of Noto Sans Lao. Use for
   * currency amounts and any column of numbers that should line up vertically.
   */
  numeric?: boolean;
}

/**
 * The app's text primitive.
 *
 * React Native does not cascade `fontFamily` the way CSS does, so every Text
 * must name its own face — which is exactly how the pre-existing screens ended
 * up with fonts and sizes drifting per file. Going through this component keeps
 * the ramp in one place and picks the correct weighted font file automatically.
 */
export function Text({
  variant = "body",
  tone = "default",
  numeric = false,
  style,
  ...rest
}: ThemedTextProps) {
  const colors = useColors();
  const ramp = typography[variant];

  const toneColor: Record<Tone, string> = {
    default: colors.foreground,
    muted: colors.mutedForeground,
    subtle: colors.subtleForeground,
    primary: colors.primaryText,
    success: colors.successText,
    warning: colors.warningText,
    destructive: colors.destructiveText,
    onPrimary: colors.primaryForeground,
  };

  const base: TextStyle = {
    fontSize: ramp.fontSize,
    lineHeight: ramp.lineHeight,
    color: toneColor[tone],
    fontFamily: fontFor(ramp.fontWeight, numeric),
  };

  return <RNText style={[base, style]} {...rest} />;
}

/**
 * Maps a numeric weight to a concrete font file. RN on Android ignores
 * `fontWeight` when a custom `fontFamily` is set, so the weight has to be
 * baked into the family name rather than layered on top of it.
 */
function fontFor(weight: string, numeric: boolean): string {
  const scale = numeric
    ? {
        "400": fonts.numRegular,
        "500": fonts.numMedium,
        "600": fonts.numSemibold,
        "700": fonts.numBold,
      }
    : {
        "400": fonts.regular,
        "500": fonts.medium,
        "600": fonts.semibold,
        "700": fonts.bold,
      };
  return scale[weight as keyof typeof scale] ?? scale["400"];
}
