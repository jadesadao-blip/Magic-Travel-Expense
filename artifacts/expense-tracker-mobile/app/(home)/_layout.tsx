import { useAuth } from "@clerk/expo";
import { setAuthTokenGetter, useGetCurrentUser } from "@workspace/api-client-react";
import { type Href, Redirect, Stack, useSegments } from "expo-router";
import { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { useColors } from "@/hooks/useColors";

export default function HomeLayout() {
  const { isSignedIn, isLoaded, getToken } = useAuth();
  const colors = useColors();
  const segments = useSegments();

  useEffect(() => {
    setAuthTokenGetter(() => getToken());
  }, [getToken]);

  const { data: currentUser, isLoading: userLoading } = useGetCurrentUser();

  if (!isLoaded) return null;
  if (!isSignedIn) return <Redirect href={"/(auth)/sign-in" as Href} />;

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
        options={{ title: "ການເດີນທາງໃໝ່", presentation: "modal" }}
      />
      <Stack.Screen name="trip/[id]" options={{ title: "" }} />
      <Stack.Screen name="trip/exchange-log" options={{ title: "ບັນທຶກແລກເງິນ" }} />
      <Stack.Screen name="trip/summary" options={{ title: "ສະຫຼຸບ" }} />
      <Stack.Screen name="batch-export" options={{ title: "ສົ່ງອອກລວມ" }} />
      <Stack.Screen name="external/index" options={{ headerShown: false }} />
      <Stack.Screen
        name="external/new"
        options={{ title: "ສ້າງການເດີນທາງໃໝ່", presentation: "modal" }}
      />
      <Stack.Screen name="external/[id]" options={{ title: "" }} />
    </Stack>
  );
}
