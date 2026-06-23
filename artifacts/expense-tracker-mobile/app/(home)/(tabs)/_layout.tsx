import { BlurView } from "expo-blur";
import { Tabs } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Feather } from "@expo/vector-icons";
import React from "react";
import { Platform, StyleSheet, View, useColorScheme } from "react-native";
import { useGetCurrentUser, useListTrips, getListTripsQueryKey } from "@workspace/api-client-react";
import { useColors } from "@/hooks/useColors";

function usePendingCount(): number {
  const { data: user } = useGetCurrentUser();
  const role = user?.role;
  const isSuperAdmin = role === "SUPER_ADMIN";
  const isManager = role === "PRESIDENT" || role === "ADMIN" || isSuperAdmin;
  const isFinance = role === "FINANCE" || role === "ADMIN" || isSuperAdmin;

  // Managers act on SUBMITTED trips; finance acts on APPROVED trips. A user who
  // is both (ADMIN/SUPER_ADMIN) must count both queues.
  const wantsSubmitted = isManager;
  const wantsApproved = isFinance;

  const { data: submitted } = useListTrips(
    { status: "SUBMITTED" as never },
    {
      query: {
        enabled: wantsSubmitted,
        queryKey: getListTripsQueryKey({ status: "SUBMITTED" as never }),
      },
    },
  );
  const { data: approved } = useListTrips(
    { status: "APPROVED" as never },
    {
      query: {
        enabled: wantsApproved,
        queryKey: getListTripsQueryKey({ status: "APPROVED" as never }),
      },
    },
  );

  const submittedCount = wantsSubmitted
    ? (submitted?.pagination?.total ?? submitted?.data?.length ?? 0)
    : 0;
  const approvedCount = wantsApproved
    ? (approved?.pagination?.total ?? approved?.data?.length ?? 0)
    : 0;
  return submittedCount + approvedCount;
}

export default function TabLayout() {
  const colors = useColors();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const isIOS = Platform.OS === "ios";
  const isWeb = Platform.OS === "web";
  const pendingCount = usePendingCount();

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        headerShown: false,
        tabBarStyle: {
          position: "absolute",
          backgroundColor: isIOS ? "transparent" : colors.background,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          elevation: 0,
          ...(isWeb ? { height: 84 } : {}),
        },
        tabBarBackground: () =>
          isIOS ? (
            <BlurView
              intensity={100}
              tint={isDark ? "dark" : "light"}
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <View
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: colors.background },
              ]}
            />
          ),
        tabBarLabelStyle: {
          fontFamily: "NotoSansLao_500Medium",
          fontSize: 11,
        },
        tabBarBadgeStyle: {
          backgroundColor: colors.destructive,
          color: colors.destructiveForeground,
          fontSize: 10,
          fontWeight: "700",
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "ການເດີນທາງ",
          tabBarIcon: ({ color }) =>
            isIOS ? (
              <SymbolView name="suitcase" tintColor={color} size={22} />
            ) : (
              <Feather name="briefcase" size={22} color={color} />
            ),
        }}
      />
      <Tabs.Screen
        name="waiting"
        options={{
          title: "ລໍຖ້າ",
          tabBarBadge: pendingCount > 0 ? pendingCount : undefined,
          tabBarIcon: ({ color }) =>
            isIOS ? (
              <SymbolView name="clock" tintColor={color} size={22} />
            ) : (
              <Feather name="clock" size={22} color={color} />
            ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: "ໂປຣໄຟລ໌",
          tabBarIcon: ({ color }) =>
            isIOS ? (
              <SymbolView name="person" tintColor={color} size={22} />
            ) : (
              <Feather name="user" size={22} color={color} />
            ),
        }}
      />
    </Tabs>
  );
}
