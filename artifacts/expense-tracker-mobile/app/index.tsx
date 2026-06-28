import { useAuth, useClerk } from "@clerk/expo";
import { Redirect } from "expo-router";

import {
  ActivityIndicator,
  View,
  Text,
  Image,
  Pressable,
  StyleSheet,
} from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
} from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Linking from "expo-linking";
import { useState, useEffect, useRef } from "react";
import appIcon from "../assets/appIcon";
import { useI18n } from "@/i18n";
import { useColors } from "@/hooks/useColors";

export default function Index() {
  const colors = useColors();
  const landing = useI18n().t.landing;
  const DEV_ROLES = landing.devRoles;
  const s = styles(colors);
  const { isSignedIn, isLoaded } = useAuth();
  const { client, setActive } = useClerk();
  const [activeRole, setActiveRole] = useState<string | null>(null);
  const [devLoading, setDevLoading] = useState<string | null>(null);
  const [devError, setDevError] = useState<string | null>(null);
  const [signInHint, setSignInHint] = useState<string | null>(null);
  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const devBodyOpacity = useSharedValue(1);
  const devBodyAnimatedStyle = useAnimatedStyle(() => ({
    opacity: devBodyOpacity.value,
  }));

  useEffect(() => {
    devBodyOpacity.value = withTiming(devLoading ? 0.4 : 1, { duration: 200 });
  }, [devLoading, devBodyOpacity]);

  useEffect(() => {
    return () => {
      if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    };
  }, []);

  function showDevError(msg: string) {
    setDevError(msg);
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    errorTimerRef.current = setTimeout(() => setDevError(null), 4000);
  }

  if (!isLoaded) {
    return (
      <View style={s.loading}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (isSignedIn) {
    return <Redirect href="/(home)/(tabs)" />;
  }

  function handleSignIn() {
    const domain = process.env.EXPO_PUBLIC_DOMAIN;
    if (domain) {
      setSignInHint(null);
      Linking.openURL(`https://${domain}`);
    } else {
      // Persist the "not configured" hint — it signals a configuration
      // problem, not a transient error, so it stays until the user
      // dismisses it (taps the hint) or taps the sign-in button again.
      setSignInHint(landing.signInHint);
    }
  }

  async function handleDevLogin(role: string) {
    if (!client || devLoading) return;
    setDevLoading(role);
    try {
      const domain = process.env.EXPO_PUBLIC_DOMAIN;
      const base = domain ? `https://${domain}` : "";
      const res = await fetch(`${base}/api/dev/sign-in-ticket`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        console.warn("[DevLogin] ticket error:", err);
        showDevError(landing.devErrorSeed);
        return;
      }
      const { ticket } = await res.json();
      const result = await client.signIn.create({ strategy: "ticket", ticket });
      if (result.status === "complete" && result.createdSessionId) {
        setActiveRole(role);
        await setActive({ session: result.createdSessionId });
      }
    } catch (e) {
      console.warn("[DevLogin] error:", e);
      showDevError(landing.devErrorApi);
    } finally {
      setDevLoading(null);
    }
  }

  return (
    <SafeAreaView style={s.container}>
      <View style={s.content}>
        <View style={s.logoWrap}>
          <View style={s.glow} />
          <Image
            source={appIcon}
            style={s.logo}
            resizeMode="cover"
            testID="landing-logo"
          />
        </View>

        <Text style={s.title} testID="landing-title">{landing.title}</Text>

        <Text style={s.subtitle} testID="landing-subtitle">
          {landing.subtitle}
        </Text>

        <Pressable
          style={({ pressed }) => [
            s.signInButton,
            pressed && s.signInButtonPressed,
          ]}
          onPress={handleSignIn}
          testID="sign-in-button"
        >
          <Text style={s.signInText}>{landing.signIn}</Text>
        </Pressable>

        {signInHint ? (
          <Pressable
            testID="sign-in-hint"
            onPress={() => setSignInHint(null)}
            accessibilityRole="button"
            accessibilityLabel={landing.dismissHintA11y}
          >
            <Text style={s.signInHint}>{signInHint}</Text>
          </Pressable>
        ) : null}
      </View>

      {__DEV__ && (
        <View style={s.devSection}>
          <Animated.View style={[s.devBody, devBodyAnimatedStyle]}>
            <Text style={s.devLabel}>{landing.devLabel}</Text>
            <View style={s.devButtons}>
              {DEV_ROLES.map(({ role, label, lao }) => {
                const isActive = activeRole === role;
                const isLoading = devLoading === role;
                return (
                  <Pressable
                    key={role}
                    testID={`dev-login-${role.toLowerCase()}`}
                    style={[s.devButton, isActive && s.devButtonActive]}
                    onPress={() => handleDevLogin(role)}
                    disabled={!!devLoading}
                  >
                    {isLoading ? (
                      <ActivityIndicator
                        size="small"
                        color={isActive ? colors.primaryForeground : colors.primary}
                      />
                    ) : (
                      <>
                        <Text
                          style={[
                            s.devButtonLabel,
                            isActive && s.devButtonLabelActive,
                          ]}
                        >
                          {label}
                        </Text>
                        <Text
                          style={[
                            s.devButtonLao,
                            isActive && s.devButtonLaoActive,
                          ]}
                        >
                          {lao}
                        </Text>
                      </>
                    )}
                  </Pressable>
                );
              })}
            </View>
          </Animated.View>
          {devLoading ? (
            <Text style={s.devStatus}>
              {landing.devSigningIn(devLoading)}
            </Text>
          ) : null}
          {devError ? (
            <Text testID="dev-login-error" style={s.devError}>
              {devError}
            </Text>
          ) : null}
        </View>
      )}

      <Text style={s.version}>{landing.version}</Text>
    </SafeAreaView>
  );
}

function styles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    loading: {
      flex: 1,
      backgroundColor: colors.background,
      alignItems: "center",
      justifyContent: "center",
    },
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 32,
    },
    logoWrap: {
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 32,
    },
    glow: {
      position: "absolute",
      width: 150,
      height: 150,
      borderRadius: 75,
      backgroundColor: colors.primary,
      opacity: 0.16,
    },
    logo: {
      width: 100,
      height: 100,
      borderRadius: 24,
    },
    title: {
      fontFamily: "Inter_700Bold",
      fontSize: 26,
      color: colors.foreground,
      textAlign: "center",
      marginBottom: 14,
      lineHeight: 34,
    },
    subtitle: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
      textAlign: "center",
      lineHeight: 22,
      marginBottom: 44,
    },
    signInButton: {
      backgroundColor: colors.primary,
      paddingVertical: 15,
      paddingHorizontal: 48,
      borderRadius: 999,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 12,
      elevation: 4,
    },
    signInButtonPressed: {
      opacity: 0.85,
    },
    signInText: {
      fontFamily: "Inter_700Bold",
      fontSize: 16,
      color: colors.primaryForeground,
    },
    devSection: {
      paddingHorizontal: 20,
      paddingBottom: 12,
      alignItems: "center",
    },
    devBody: {
      alignItems: "center",
    },
    devLabel: {
      fontFamily: "Inter_500Medium",
      fontSize: 11,
      color: colors.mutedForeground,
      letterSpacing: 1,
      marginBottom: 10,
      textTransform: "uppercase",
      opacity: 0.6,
    },
    devButtons: {
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "center",
      gap: 8,
    },
    devButton: {
      borderWidth: 1,
      borderColor: colors.primary,
      borderRadius: colors.radiusInput,
      paddingVertical: 6,
      paddingHorizontal: 12,
      alignItems: "center",
      minWidth: 72,
    },
    devButtonActive: {
      backgroundColor: colors.primary,
    },
    devButtonLabel: {
      fontFamily: "Inter_600SemiBold",
      fontSize: 10,
      color: colors.primary,
      letterSpacing: 0.5,
    },
    devButtonLabelActive: {
      color: colors.primaryForeground,
    },
    devButtonLao: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.primary,
      marginTop: 2,
    },
    devButtonLaoActive: {
      color: colors.primaryForeground,
    },
    devStatus: {
      fontFamily: "Inter_500Medium",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 10,
      textAlign: "center",
    },
    devError: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.destructive,
      marginTop: 10,
      textAlign: "center",
    },
    signInHint: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.warning,
      marginTop: 12,
      textAlign: "center",
    },
    version: {
      fontFamily: "Inter_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
      textAlign: "center",
      paddingBottom: 16,
      opacity: 0.5,
    },
  });
}
