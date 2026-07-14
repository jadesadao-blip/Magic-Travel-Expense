import React, { useEffect, useRef } from "react";
import { Animated, ScrollView, View } from "react-native";
import { useColors } from "@/hooks/useColors";

function useSkeleton() {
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

  return opacity;
}

function Bone({
  opacity,
  style,
}: {
  opacity: Animated.AnimatedInterpolation<number>;
  style: object;
}) {
  const colors = useColors();
  return (
    <Animated.View
      style={[
        { backgroundColor: colors.secondary, borderRadius: 3 },
        { opacity },
        style,
      ]}
    />
  );
}

function OverviewSkeleton() {
  const colors = useColors();
  const opacity = useSkeleton();
  const b = (style: object) => <Bone opacity={opacity} style={style} />;

  return (
    <View
      style={{
        margin: 16,
        backgroundColor: colors.card,
        borderRadius: colors.radius,
        borderWidth: 1,
        borderColor: colors.border,
        padding: 16,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          marginBottom: 14,
        }}
      >
        <View style={{ gap: 6 }}>
          {b({ height: 11, width: 70 })}
          {b({ height: 22, width: 130 })}
        </View>
        <View style={{ alignItems: "flex-end", gap: 6 }}>
          {b({ height: 11, width: 60 })}
          {b({ height: 22, width: 110 })}
        </View>
      </View>
      {b({ height: 4, width: "100%", borderRadius: 2, marginBottom: 12 })}
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        {b({ height: 11, width: "40%" })}
        {b({ height: 11, width: 45 })}
      </View>
    </View>
  );
}

function CategoryChipsSkeleton() {
  const colors = useColors();
  const opacity = useSkeleton();
  const b = (style: object) => <Bone opacity={opacity} style={style} />;

  return (
    <View style={{ paddingHorizontal: 16, marginBottom: 16 }}>
      {b({ height: 14, width: 80, marginBottom: 12 })}
      <ScrollView showsVerticalScrollIndicator={false} horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {[130, 130, 130].map((w, i) => (
            <View
              key={i}
              style={{
                width: w,
                backgroundColor: colors.card,
                borderRadius: colors.radius,
                borderWidth: 1,
                borderColor: colors.border,
                padding: 12,
                gap: 6,
              }}
            >
              {b({ height: 11, width: "60%" })}
              {b({ height: 15, width: "75%" })}
              {b({ height: 11, width: "50%", marginBottom: 6 })}
              {b({ height: 3, width: "100%", borderRadius: 2 })}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

function TimelineSkeleton() {
  const colors = useColors();
  const opacity = useSkeleton();
  const b = (style: object) => <Bone opacity={opacity} style={style} />;

  const ExpenseRowSkeleton = () => (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      }}
    >
      {b({ width: 36, height: 36, borderRadius: colors.radius })}
      <View style={{ flex: 1, gap: 5 }}>
        {b({ height: 13, width: "60%" })}
        {b({ height: 10, width: "35%" })}
      </View>
      <View style={{ alignItems: "flex-end", gap: 5 }}>
        {b({ height: 13, width: 90 })}
        {b({ height: 10, width: 60 })}
      </View>
    </View>
  );

  return (
    <View style={{ paddingHorizontal: 16 }}>
      {b({ height: 14, width: 80, marginBottom: 12 })}
      {[2, 3].map((count, di) => (
        <View key={di} style={{ marginBottom: 16 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              marginBottom: 4,
            }}
          >
            {b({ height: 22, width: 70, borderRadius: 11 })}
            {b({ height: 11, width: 80 })}
            {b({ height: 11, width: 60, marginLeft: "auto" })}
          </View>
          {Array.from({ length: count }).map((_, ei) => (
            <ExpenseRowSkeleton key={ei} />
          ))}
        </View>
      ))}
    </View>
  );
}

export function TripDetailSkeleton() {
  const colors = useColors();
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 120 }}
        scrollEnabled={false}
      >
        <OverviewSkeleton />
        <CategoryChipsSkeleton />
        <TimelineSkeleton />
      </ScrollView>
    </View>
  );
}
