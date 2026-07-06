import { useAuth } from "@clerk/expo";
import { setAuthTokenGetter, useGetCurrentUser } from "@workspace/api-client-react";
import { type Href, Redirect, Stack, useSegments } from "expo-router";
import { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import OnboardingGate, { needsOnboarding } from "@/components/OnboardingGate";
import PendingApprovalGate from "@/components/PendingApprovalGate";
import { useColors } from "@/hooks/useColors";
import { useI18n } from "@/i18n";

export default function HomeLayout() {
  const { isSignedIn, isLoaded, getToken } = useAuth();
  const colors = useColors();
  const segments = useSegments();
  const nav = useI18n().t.nav;

  useEffect(() => {
    setAuthTokenGetter(() => getToken());
  }, [getToken]);

  const { data: currentUser, isLoading: userLoading } = useGetCurrentUser();

  if (!isLoaded) return null;
  if (!isSignedIn) return <Redirect href={"/" as Href} />;

  // Wait for the profile before deciding which experience to render, so an
  // external (activities-based) user never flashes the employee dashboard.
  if (userLoading || !currentUser) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  const inExternal = (segments as string[]).includes("external");
  if (currentUser.isExternal && !inExternal) {
    return <Redirect href={"/(home)/external" as Href} />;
  }
  if (!currentUser.isExternal && inExternal) {
    return <Redirect href={"/(home)/(tabs)" as Href} />;
  }

  // Employee (non-external) users must finish their profile before reaching the
  // tabs. This mirrors the web OnboardingGuard so a new/PENDING user can't skip
  // profile setup by never opening the Settings tab.
  if (!currentUser.isExternal && needsOnboarding(currentUser)) {
    return <OnboardingGate />;
  }

  // A user who has finished their profile but hasn't yet been activated by an
  // admin sits in PENDING. Without this branch they'd be dropped into the tabs
  // where API calls return empty/failing with no explanation. Mirrors the web
  // PendingApprovalScreen (OnboardingGuard branch in App.tsx).
  if (!currentUser.isExternal && currentUser.status === "PENDING") {
    return <PendingApprovalGate />;
  }

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.foreground,
        headerTitleStyle: {
          fontFamily: "NotoSansLao_700Bold",
          fontSize: 17,
        },
        headerShadowVisible: false,
        headerBackTitle: "",
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen
        name="trip/new"
        options={{ title: nav.tripNew, presentation: "modal" }}
      />
      <Stack.Screen name="trip/[id]" options={{ title: "" }} />
      <Stack.Screen name="trip/exchange-log" options={{ title: nav.exchangeLog }} />
      <Stack.Screen name="trip/summary" options={{ title: nav.summary }} />
      <Stack.Screen name="batch-export" options={{ title: nav.batchExport }} />
      <Stack.Screen name="external/index" options={{ headerShown: false }} />
      <Stack.Screen
        name="external/new"
        options={{ title: nav.externalNew, presentation: "modal" }}
      />
      <Stack.Screen name="external/[id]" options={{ title: "" }} />
    </Stack>
  );
}
