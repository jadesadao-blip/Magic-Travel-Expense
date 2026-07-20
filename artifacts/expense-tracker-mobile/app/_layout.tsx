import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from "@expo-google-fonts/inter";
import {
  NotoSansLao_400Regular,
  NotoSansLao_500Medium,
  NotoSansLao_600SemiBold,
  NotoSansLao_700Bold,
  useFonts,
} from "@expo-google-fonts/noto-sans-lao";
import { ClerkLoaded, ClerkProvider, useAuth } from "@clerk/expo";
import { tokenCache } from "@clerk/expo/token-cache";
import { Feather } from "@expo/vector-icons";
import { setAuthTokenGetter, setBaseUrl } from "@workspace/api-client-react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ActionSheetProvider } from "@expo/react-native-action-sheet";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect, useState } from "react";
import { Platform, StatusBar, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AnimatedSplash } from "@/components/AnimatedSplash";
import { LanguageProvider } from "@/i18n";
import { ThemeProvider } from "@/theme/ThemeProvider";
import { useColors } from "@/hooks/useColors";
import { injectWebFonts } from "@/constants/webFonts";
import { installDefaultFont } from "@/constants/defaultFont";

// On web, the dev-server HTML shell does NOT run `app/+html.tsx`, and expo-font's
// runtime FontFace loader is unreliable in a sandboxed iframe — so Lao text
// falls back to a system serif. Inject the real @font-face rules at module load
// so the browser has Noto Sans Lao + Inter regardless. No-op on native.
//
// React Native also does not cascade fontFamily the way CSS does: a <Text> with
// no explicit family renders in the platform default — which on web is a serif.
// Install a global default (Noto Sans Lao, which also covers Latin) so nothing
// falls back to serif; explicit per-component fonts still win. Web-only: native's
// default font is already a sans-serif, and patching Text there would override
// nested weight inheritance for no benefit.
if (Platform.OS === "web") {
  injectWebFonts();
  installDefaultFont();
}

/**
 * Module-level flag so the animated splash plays only on a cold launch.
 * It survives re-renders but resets when the JS bundle reloads (a fresh
 * launch), which is exactly the cadence we want.
 */
let hasPlayedSplash = false;

// On web (canvas "Simulate on Web") expo-splash-screen hides #root via CSS
// immediately at module-init. If hideAsync() is never called (e.g. font
// loading hangs in an iframe), the screen stays permanently white. The splash
// animation is skipped on web anyway, so simply don't hide the root at all.
if (Platform.OS !== "web") {
  SplashScreen.preventAutoHideAsync();
}

const queryClient = new QueryClient();

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

if (process.env.EXPO_PUBLIC_DOMAIN) {
  setBaseUrl(`https://${process.env.EXPO_PUBLIC_DOMAIN}`);
}

/**
 * Wires the Clerk bearer token into the API client synchronously during
 * render, BEFORE any child screen's react-query hooks mount and fire their
 * first fetch. Previously this was done in a useEffect inside (home)/_layout,
 * which runs AFTER the first queries — on native (no session cookies, unlike
 * web) those first requests went out without an Authorization header, got
 * 401s, and screens showed "failed to load".
 */
function AuthTokenBridge({ children }: { children: React.ReactNode }) {
  const { getToken } = useAuth();
  setAuthTokenGetter(() => getToken());
  return <>{children}</>;
}

/**
 * Paints the window behind the navigator in the theme's canvas color and keeps
 * the OS status bar legible against it. Without this, every push/pop animation
 * flashes the platform default (white) between screens.
 */
function ThemedShell({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <StatusBar
        barStyle={colors.scheme === "dark" ? "light-content" : "dark-content"}
        backgroundColor={colors.background}
      />
      {children}
    </View>
  );
}

function RootLayoutNav() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="(home)" />
      {/* Design-system gallery at /prototype. Declared outside (home) so it
          bypasses the auth gate; the screen itself is __DEV__-guarded. */}
      <Stack.Screen name="prototype" />
      {/* Interactive redesign prototype at /proto. Same __DEV__ guard. */}
      <Stack.Screen name="proto" />
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    NotoSansLao_400Regular,
    NotoSansLao_500Medium,
    NotoSansLao_600SemiBold,
    NotoSansLao_700Bold,
    // Preload the Feather icon font explicitly. On native, @expo/vector-icons
    // lazy-loads it on first render — if that async load stalls (slow tunnel
    // to the dev server), icons render as blank boxes. Bundling it into the
    // splash-gated font load guarantees icons are ready before any screen.
    ...Feather.font,
  });

  const [splashDone, setSplashDone] = useState(hasPlayedSplash);

  useEffect(() => {
    // On web the FontFace.load() promises can hang silently in an iframe
    // (canvas "Simulate on Web"), so fontsLoaded may never become true and
    // fontError may never be set.  SplashScreen.preventAutoHideAsync() hides
    // the root element via CSS — if hideAsync() is never called, the app
    // stays invisible behind a white browser background even though React is
    // rendering correctly.  Unhide immediately on web; on native, wait for
    // fonts as usual.
    if (fontsLoaded || fontError || Platform.OS === "web") {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  // On web (canvas "Simulate on Web"), FontFace.load() can hang in an iframe
  // context without ever resolving or rejecting, leaving fontsLoaded=false and
  // fontError=null forever → permanent white browser background. Proceed on
  // web immediately; system fonts show briefly until custom fonts load (tiny
  // FOUC), which is far better than a permanent blank screen.
  if (!fontsLoaded && !fontError && Platform.OS !== "web") return null;

  // On web (canvas "Simulate on Web") ClerkLoaded may never fire if the iframe
  // is sandboxed in a way that blocks cookie/storage access, preventing Clerk
  // from completing its initialization. Skipping ClerkLoaded on web lets the
  // component tree render immediately; index.tsx's !isLoaded guard shows a
  // spinner while Clerk initializes, and the login UI once it resolves.
  const appContent = (
    <SafeAreaProvider>
      {/* ThemeProvider sits outside ErrorBoundary because ErrorFallback itself
          renders through useColors() — a crash must not also lose the theme. */}
      <ThemeProvider>
        <ErrorBoundary>
          <LanguageProvider>
            <QueryClientProvider client={queryClient}>
              <GestureHandlerRootView style={{ flex: 1, minWidth: 0 }}>
                <ActionSheetProvider>
                  <ThemedShell>
                    <RootLayoutNav />
                  </ThemedShell>
                </ActionSheetProvider>
                {!splashDone && Platform.OS !== "web" && (
                  <AnimatedSplash
                    onFinish={() => {
                      hasPlayedSplash = true;
                      setSplashDone(true);
                    }}
                  />
                )}
              </GestureHandlerRootView>
            </QueryClientProvider>
          </LanguageProvider>
        </ErrorBoundary>
      </ThemeProvider>
    </SafeAreaProvider>
  );

  return (
    <ClerkProvider publishableKey={publishableKey ?? ""} tokenCache={tokenCache}>
      <AuthTokenBridge>
        {Platform.OS === "web" ? appContent : <ClerkLoaded>{appContent}</ClerkLoaded>}
      </AuthTokenBridge>
    </ClerkProvider>
  );
}
