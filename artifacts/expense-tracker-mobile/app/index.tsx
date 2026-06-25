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
import appIcon from "../assets/icon.png";

const YELLOW = "#E8FF00";
const BLACK = "#000000";

const DEV_ROLES: Array<{ role: string; label: string; lao: string }> = [
  { role: "EMPLOYEE", label: "EMPLOYEE", lao: "ພະນັກງານ" },
  { role: "MANAGER", label: "PRESIDENT", lao: "ປະທານ" },
  { role: "FINANCE", label: "FINANCE", lao: "ການເງິນ" },
  { role: "ADMIN", label: "ADMIN", lao: "ແອດມິນ" },
  { role: "SUPER_ADMIN", label: "SUPER_ADMIN", lao: "ສູເປີ" },
];

export default function Index() {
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
      <View style={styles.container}>
        <ActivityIndicator color={YELLOW} />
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
      setSignInHint(
        "ຍັງບໍ່ໄດ້ຕັ້ງຄ່າ — ຕິດຕໍ່ຜູ້ດູແລລະບົບ (Not configured — contact your admin) · ແຕະເພື່ອປິດ (tap to dismiss)",
      );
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
        showDevError(
          "ເຂົ້າສູ່ລະບົບບໍ່ສຳເລັດ — ແລ່ນ seed-test-users (Login failed — run seed-test-users)",
        );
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
      showDevError(
        "ເຂົ້າສູ່ລະບົບບໍ່ສຳເລັດ — ກວດສອບການເຊື່ອມຕໍ່ API (Login failed — check API connection)",
      );
    } finally {
      setDevLoading(null);
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        <Image
          source={appIcon}
          style={styles.logo}
          resizeMode="cover"
          testID="landing-logo"
        />

        <Text style={styles.title} testID="landing-title">Magic Travel Expense Manager</Text>

        <Text style={styles.subtitle} testID="landing-subtitle">
          {"ແຈ້ງບັນທຶກຄ່າໃຊ້ຈ່າຍຕາມເດີນທາງທີ່ໄວ້ໃຈໄດ້. ບັນທຶກທຸກລາຍຈ່າຍຢ່າງຖ້ດເຈນ ແລະ ງ່າຍດາຍ."}
        </Text>

        <Pressable
          style={({ pressed }) => [
            styles.signInButton,
            pressed && styles.signInButtonPressed,
          ]}
          onPress={handleSignIn}
          testID="sign-in-button"
        >
          <Text style={styles.signInText}>ເລີ້ນສູ່ລະບົບ (Sign In)</Text>
        </Pressable>

        {signInHint ? (
          <Pressable
            testID="sign-in-hint"
            onPress={() => setSignInHint(null)}
            accessibilityRole="button"
            accessibilityLabel="Dismiss hint"
          >
            <Text style={styles.signInHint}>{signInHint}</Text>
          </Pressable>
        ) : null}
      </View>

      {__DEV__ && (
        <View style={styles.devSection}>
          <Animated.View style={[styles.devBody, devBodyAnimatedStyle]}>
            <Text style={styles.devLabel}>DEV · ທົດສອບ ROLE</Text>
            <View style={styles.devButtons}>
              {DEV_ROLES.map(({ role, label, lao }) => {
                const isActive = activeRole === role;
                const isLoading = devLoading === role;
                return (
                  <Pressable
                    key={role}
                    testID={`dev-login-${role.toLowerCase()}`}
                    style={[styles.devButton, isActive && styles.devButtonActive]}
                    onPress={() => handleDevLogin(role)}
                    disabled={!!devLoading}
                  >
                    {isLoading ? (
                      <ActivityIndicator
                        size="small"
                        color={isActive ? BLACK : YELLOW}
                      />
                    ) : (
                      <>
                        <Text
                          style={[
                            styles.devButtonLabel,
                            isActive && styles.devButtonLabelActive,
                          ]}
                        >
                          {label}
                        </Text>
                        <Text
                          style={[
                            styles.devButtonLao,
                            isActive && styles.devButtonLaoActive,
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
            <Text style={styles.devStatus}>
              {`Signing in as ${devLoading}\u2026`}
            </Text>
          ) : null}
          {devError ? (
            <Text testID="dev-login-error" style={styles.devError}>
              {devError}
            </Text>
          ) : null}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BLACK,
  },
  content: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  logo: {
    width: 80,
    height: 80,
    borderRadius: 18,
    marginBottom: 32,
  },
  title: {
    fontFamily: "Inter_700Bold",
    fontSize: 26,
    color: "#FFFFFF",
    textAlign: "center",
    marginBottom: 16,
    lineHeight: 34,
  },
  subtitle: {
    fontFamily: "NotoSansLao_400Regular",
    fontSize: 14,
    color: "#AAAAAA",
    textAlign: "center",
    lineHeight: 22,
    marginBottom: 48,
  },
  signInButton: {
    backgroundColor: YELLOW,
    paddingVertical: 14,
    paddingHorizontal: 40,
    borderRadius: 50,
  },
  signInButtonPressed: {
    opacity: 0.85,
  },
  signInText: {
    fontFamily: "Inter_700Bold",
    fontSize: 16,
    color: BLACK,
  },
  devSection: {
    paddingHorizontal: 20,
    paddingBottom: 24,
    alignItems: "center",
  },
  devBody: {
    alignItems: "center",
  },
  devLabel: {
    fontFamily: "Inter_500Medium",
    fontSize: 11,
    color: "#555555",
    letterSpacing: 1,
    marginBottom: 10,
    textTransform: "uppercase",
  },
  devButtons: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
  },
  devButton: {
    borderWidth: 1,
    borderColor: YELLOW,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    alignItems: "center",
    minWidth: 72,
  },
  devButtonActive: {
    backgroundColor: YELLOW,
  },
  devButtonLabel: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 10,
    color: YELLOW,
    letterSpacing: 0.5,
  },
  devButtonLabelActive: {
    color: BLACK,
  },
  devButtonLao: {
    fontFamily: "NotoSansLao_400Regular",
    fontSize: 11,
    color: YELLOW,
    marginTop: 2,
  },
  devButtonLaoActive: {
    color: BLACK,
  },
  devStatus: {
    fontFamily: "Inter_500Medium",
    fontSize: 12,
    color: "#AAAAAA",
    marginTop: 10,
    textAlign: "center",
  },
  devError: {
    fontFamily: "NotoSansLao_400Regular",
    fontSize: 12,
    color: "#FF6B6B",
    marginTop: 10,
    textAlign: "center",
  },
  signInHint: {
    fontFamily: "NotoSansLao_400Regular",
    fontSize: 13,
    color: "#FFA040",
    marginTop: 12,
    textAlign: "center",
  },
});
