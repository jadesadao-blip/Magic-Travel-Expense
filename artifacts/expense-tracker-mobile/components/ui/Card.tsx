import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { PressableScale } from "@/components/PressableScale";
import { radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { tapFeedback } from "@/utils/haptics";

export interface CardProps {
  children: React.ReactNode;
  /** Makes the whole card a touch target. */
  onPress?: () => void;
  /**
   * Shadow depth. Dark mode leans on the border for separation since shadows
   * are nearly invisible against a black canvas; light mode leans on the shadow.
   */
  elevation?: 0 | 1 | 2;
  /** Set false for cards that should read as flush with the background. */
  bordered?: boolean;
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** The standard content container: rounded surface, hairline border, optional lift. */
export function Card({
  children,
  onPress,
  elevation = 1,
  bordered = true,
  padded = true,
  style,
  testID,
}: CardProps) {
  const colors = useColors();

  const base: ViewStyle = {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: padded ? spacing.lg : 0,
    borderWidth: bordered ? StyleSheet.hairlineWidth * 2 : 0,
    borderColor: colors.border,
    ...(colors.scheme === "light" ? colors.elevation(elevation) : colors.elevation(0)),
  };

  if (!onPress) {
    return (
      <View testID={testID} style={[base, style]}>
        {children}
      </View>
    );
  }

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      scaleTo={0.985}
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      style={[base, style]}
    >
      {children}
    </PressableScale>
  );
}
