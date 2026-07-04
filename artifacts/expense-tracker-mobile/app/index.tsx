import { useAuth, useClerk, useSignIn } from "@clerk/expo";
import { Redirect, useRouter, type Href } from "expo-router";

import {
  ActivityIndicator,
  View,
  Text,
  Image,
  Pressable,
  StyleSheet,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
} from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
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
  const { signIn, fetchStatus } = useSignIn();
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [signInError, setSignInError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [needsCode, setNeedsCode] = useState(false);

  const [activeRole, setActiveRole] = useState<string | null>(null);
  const [devLoading, setDevLoading] = useState<string | null>(null);
  const [devError, setDevError] = useState<string | null>(null);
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

  async function finalizeSignIn() {
    // finalize() sets the created session active; once isSignedIn flips true
    // the top-level Redirect above sends the user to the native tabs. We still
    // navigate explicitly as a fallback for platforms where re-render is
    // delayed.
    await signIn.finalize({
      navigate: ({ session }) => {
        if (session?.currentTask) return;
        router.replace("/(home)/(tabs)" as Href);
      },
    });
  }

  async function handleSignIn() {
    if (submitting || !email.trim() || !password) return;
    setSignInError(null);
    setSubmitting(true);
    try {
      const { error } = await signIn.password({
        emailAddress: email.trim(),
        password,
      });
      if (error) {
        setSignInError(landing.signInError);
        return;
      }
      if (signIn.status === "complete") {
        await finalizeSignIn();
      } else if (signIn.status === "needs_client_trust") {
        const emailFactor = signIn.supportedSecondFactors?.find(
          (f) => f.strategy === "email_code",
        );
        if (emailFactor) {
          await signIn.mfa.sendEmailCode();
          setNeedsCode(true);
        } else {
          setSignInError(landing.signInError);
        }
      } else {
        setSignInError(landing.signInError);
      }
    } catch {
      setSignInError(landing.signInError);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyCode() {
    if (submitting || !code.trim()) return;
    setSignInError(null);
    setSubmitting(true);
    try {
      await signIn.mfa.verifyEmailCode({ code: code.trim() });
      if (signIn.status === "complete") {
        await finalizeSignIn();
      } else {
        setSignInError(landing.signInError);
      }
    } catch {
      setSignInError(landing.signInError);
    } finally {
      setSubmitting(false);
    }
  }

  function resetToSignIn() {
    setNeedsCode(false);
    setCode("");
    setSignInError(null);
    signIn.reset?.();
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

  const busy = submitting || fetchStatus === "fetching";

  return (
    <SafeAreaView style={s.container}>
      <KeyboardAvoidingView
        style={s.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={s.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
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

            <Text style={s.title} testID="landing-title">
              {landing.title}
            </Text>

            {needsCode ? (
              <>
                <Text style={s.subtitle}>{landing.verifyHint}</Text>
                <View style={s.form}>
                  <Text style={s.label}>{landing.verifyTitle}</Text>
                  <TextInput
                    style={s.input}
                    value={code}
                    onChangeText={setCode}
                    placeholder={landing.verifyPlaceholder}
                    placeholderTextColor={colors.mutedForeground}
                    keyboardType="number-pad"
                    autoFocus
                    testID="verify-code-input"
                  />

                  {signInError ? (
                    <Text style={s.formError} testID="sign-in-error">
                      {signInError}
                    </Text>
                  ) : null}

                  <Pressable
                    style={({ pressed }) => [
                      s.signInButton,
                      busy && s.signInButtonDisabled,
                      pressed && s.signInButtonPressed,
                    ]}
                    onPress={handleVerifyCode}
                    disabled={busy}
                    testID="verify-code-button"
                  >
                    {busy ? (
                      <ActivityIndicator color={colors.primaryForeground} />
                    ) : (
                      <Text style={s.signInText}>{landing.verifyButton}</Text>
                    )}
                  </Pressable>

                  <View style={s.secondaryRow}>
                    <Pressable
                      onPress={() => signIn.mfa.sendEmailCode()}
                      disabled={busy}
                      hitSlop={8}
                    >
                      <Text style={s.secondaryLink}>{landing.resendCode}</Text>
                    </Pressable>
                    <Pressable onPress={resetToSignIn} hitSlop={8}>
                      <Text style={s.secondaryLink}>{landing.startOver}</Text>
                    </Pressable>
                  </View>
                </View>
              </>
            ) : (
              <>
                <Text style={s.subtitle} testID="landing-subtitle">
                  {landing.subtitle}
                </Text>

                <View style={s.form}>
                  <Text style={s.label}>{landing.email}</Text>
                  <TextInput
                    style={s.input}
                    value={email}
                    onChangeText={setEmail}
                    placeholder={landing.emailPlaceholder}
                    placeholderTextColor={colors.mutedForeground}
                    autoCapitalize="none"
                    autoComplete="email"
                    keyboardType="email-address"
                    testID="email-input"
                  />

                  <Text style={s.label}>{landing.password}</Text>
                  <TextInput
                    style={s.input}
                    value={password}
                    onChangeText={setPassword}
                    placeholder={landing.passwordPlaceholder}
                    placeholderTextColor={colors.mutedForeground}
                    secureTextEntry
                    autoComplete="password"
                    onSubmitEditing={handleSignIn}
                    testID="password-input"
                  />

                  {signInError ? (
                    <Text style={s.formError} testID="sign-in-error">
                      {signInError}
                    </Text>
                  ) : null}

                  <Pressable
                    style={({ pressed }) => [
                      s.signInButton,
                      (busy || !email.trim() || !password) &&
                        s.signInButtonDisabled,
                      pressed && s.signInButtonPressed,
                    ]}
                    onPress={handleSignIn}
                    disabled={busy || !email.trim() || !password}
                    testID="sign-in-button"
                  >
                    {busy ? (
                      <ActivityIndicator color={colors.primaryForeground} />
                    ) : (
                      <Text style={s.signInText}>{landing.signIn}</Text>
                    )}
                  </Pressable>
                </View>
              </>
            )}
          </View>

          {__DEV__ && !needsCode && (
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
                            color={
                              isActive ? colors.primaryForeground : colors.primary
                            }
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
        </ScrollView>
      </KeyboardAvoidingView>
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
    flex: {
      flex: 1,
    },
    scrollContent: {
      flexGrow: 1,
      justifyContent: "center",
      paddingVertical: 24,
    },
    content: {
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 32,
    },
    logoWrap: {
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 24,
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
      width: 88,
      height: 88,
      borderRadius: 24,
    },
    title: {
      fontFamily: "Inter_700Bold",
      fontSize: 24,
      color: colors.foreground,
      textAlign: "center",
      marginBottom: 12,
      lineHeight: 32,
    },
    subtitle: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
      textAlign: "center",
      lineHeight: 22,
      marginBottom: 28,
    },
    form: {
      width: "100%",
      maxWidth: 400,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: colors.radiusCard,
      padding: 20,
    },
    label: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.foreground,
      marginBottom: 8,
    },
    input: {
      width: "100%",
      minHeight: 48,
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: colors.radiusInput,
      paddingHorizontal: 16,
      paddingVertical: 12,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 15,
      color: colors.foreground,
      marginBottom: 16,
    },
    formError: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.destructive,
      marginBottom: 14,
    },
    signInButton: {
      width: "100%",
      minHeight: 50,
      backgroundColor: colors.primary,
      paddingVertical: 14,
      paddingHorizontal: 24,
      borderRadius: 999,
      alignItems: "center",
      justifyContent: "center",
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 12,
      elevation: 4,
    },
    signInButtonPressed: {
      opacity: 0.85,
    },
    signInButtonDisabled: {
      opacity: 0.5,
    },
    signInText: {
      fontFamily: "Inter_700Bold",
      fontSize: 16,
      color: colors.primaryForeground,
    },
    secondaryRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      marginTop: 18,
      paddingHorizontal: 4,
    },
    secondaryLink: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.primary,
      paddingVertical: 6,
    },
    devSection: {
      paddingHorizontal: 20,
      paddingTop: 28,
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
    version: {
      fontFamily: "Inter_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
      textAlign: "center",
      paddingTop: 16,
      paddingBottom: 16,
      opacity: 0.5,
    },
  });
}
