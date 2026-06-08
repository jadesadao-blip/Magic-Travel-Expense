import React, { useEffect, useRef } from "react";
import { Animated, StyleProp, ViewStyle } from "react-native";
import { useColors } from "@/hooks/useColors";

interface SkeletonBoneProps {
  width: number | `${number}%`;
  height: number;
  style?: StyleProp<ViewStyle>;
}

export function SkeletonBone({ width, height, style }: SkeletonBoneProps) {
  const colors = useColors();
  const shimmer = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(shimmer, {
          toValue: 1,
          duration: 900,
          useNativeDriver: true,
        }),
        Animated.timing(shimmer, {
          toValue: 0,
          duration: 900,
          useNativeDriver: true,
        }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [shimmer]);

  const opacity = shimmer.interpolate({
    inputRange: [0, 1],
    outputRange: [0.35, 0.65],
  });

  return (
    <Animated.View
      style={[
        {
          backgroundColor: colors.secondary,
          borderRadius: 3,
          width,
          height,
        },
        { opacity },
        style,
      ]}
    />
  );
}
