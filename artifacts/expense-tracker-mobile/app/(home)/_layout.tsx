import { useAuth } from "@clerk/expo";
import { setAuthTokenGetter } from "@workspace/api-client-react";
import { type Href, Redirect, Stack } from "expo-router";
import { useEffect } from "react";
import { useColors } from "@/hooks/useColors";

export default function HomeLayout() {
  const { isSignedIn, isLoaded, getToken } = useAuth();
  const colors = useColors();

  useEffect(() => {
    setAuthTokenGetter(() => getToken());
  }, [getToken]);

  if (!isLoaded) return null;
  if (!isSignedIn) return <Redirect href={"/(auth)/sign-in" as Href} />;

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
    </Stack>
  );
}
