import { useAuth, useClerk, useSignIn, useSignUp, useSSO } from "@clerk/expo";
import { Redirect, useRouter, type Href } from "expo-router";
import * as AuthSession from "expo-auth-session";
import * as WebBrowser from "expo-web-browser";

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

// Complete any pending browser auth session (required for SSO on native).
WebBrowser.maybeCompleteAuthSession();

export default function Index() {
  const colors = useColors();
  const landing = useI18n().t.landing;
  const DEV_ROLES = landing.devRoles;
  const s = styles(colors);
  const { isSignedIn, isLoaded } = useAuth();
  const { client, setActive } = useClerk();
  const { signIn, fetchStatus } = useSignIn();
  const { signUp } = useSignUp();
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [signInError, setSignInError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [needsCode, setNeedsCode] = useState(false);
  // Which auth screen is showing: sign-in (default), sign-up (+ email code
  // verification), or forgot-password (send code, then code + new password).
  const [view, setView] = useState<
    | "signIn"
    | "signUp"
    | "signUpVerify"
    | "forgot"
    | "forgotVerify"
    | "phone"
    | "phoneVerify"
  >("signIn");
  const [phone, setPhone] = useState("");
  const { startSSOFlow } = useSSO();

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
        <ActivityIndicator color={colors.primaryText} />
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
    setNewPassword("");
    setPhone("");
    setSignInError(null);
    setView("signIn");
    signIn.reset?.();
  }

  function switchView(next: typeof view) {
    setSignInError(null);
    setCode("");
    setNewPassword("");
    setView(next);
  }

  async function handleSignUp() {
    if (submitting || !signUp || !email.trim() || !password) return;
    setSignInError(null);
    setSubmitting(true);
    try {
      const { error } = await signUp.password({
        emailAddress: email.trim(),
        password,
      });
      if (error) {
        setSignInError(landing.signUpError);
        return;
      }
      if (signUp.status === "complete") {
        await signUp.finalize({
          navigate: () => router.replace("/(home)/(tabs)" as Href),
        });
      } else {
        // Email verification required before the account is created.
        await signUp.verifications.sendEmailCode();
        setView("signUpVerify");
      }
    } catch {
      setSignInError(landing.signUpError);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSignUpVerify() {
    if (submitting || !signUp || !code.trim()) return;
    setSignInError(null);
    setSubmitting(true);
    try {
      const { error } = await signUp.verifications.verifyEmailCode({
        code: code.trim(),
      });
      if (error || signUp.status !== "complete") {
        setSignInError(landing.signUpError);
        return;
      }
      await signUp.finalize({
        navigate: () => router.replace("/(home)/(tabs)" as Href),
      });
    } catch {
      setSignInError(landing.signUpError);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleForgotSendCode() {
    if (submitting || !email.trim()) return;
    setSignInError(null);
    setSubmitting(true);
    try {
      const { error: createError } = await signIn.create({
        identifier: email.trim(),
      });
      if (createError) {
        setSignInError(landing.forgotError);
        return;
      }
      const { error } = await signIn.resetPasswordEmailCode.sendCode();
      if (error) {
        setSignInError(landing.forgotError);
        return;
      }
      setView("forgotVerify");
    } catch {
      setSignInError(landing.forgotError);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResetPassword() {
    if (submitting || !code.trim() || !newPassword) return;
    setSignInError(null);
    setSubmitting(true);
    try {
      const { error: verifyError } =
        await signIn.resetPasswordEmailCode.verifyCode({ code: code.trim() });
      if (verifyError) {
        setSignInError(landing.resetPasswordError);
        return;
      }
      const { error } = await signIn.resetPasswordEmailCode.submitPassword({
        password: newPassword,
        signOutOfOtherSessions: true,
      });
      if (error) {
        setSignInError(landing.resetPasswordError);
        return;
      }
      if (signIn.status === "complete") {
        await finalizeSignIn();
      } else {
        resetToSignIn();
      }
    } catch {
      setSignInError(landing.resetPasswordError);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSSO(strategy: "oauth_apple" | "oauth_google") {
    if (submitting) return;
    setSignInError(null);
    setSubmitting(true);
    try {
      const {
        createdSessionId,
        setActive: ssoSetActive,
        signIn: ssoSignIn,
        signUp: ssoSignUp,
      } = await startSSOFlow({
        strategy,
        redirectUrl: AuthSession.makeRedirectUri(),
      });
      if (createdSessionId && ssoSetActive) {
        await ssoSetActive({ session: createdSessionId });
        router.replace("/(home)/(tabs)" as Href);
        return;
      }
      // No session: if Clerk returned an in-progress signIn/signUp, extra
      // steps are required (e.g. MFA) that this screen doesn't handle —
      // surface an error instead of silently dead-ending. If neither is
      // present the user cancelled the browser flow; stay silent.
      if (ssoSignIn || ssoSignUp) {
        setSignInError(landing.ssoError);
      }
    } catch {
      setSignInError(landing.ssoError);
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePhoneSendCode() {
    if (submitting || !phone.trim()) return;
    setSignInError(null);
    setSubmitting(true);
    try {
      const { error } = await signIn.phoneCode.sendCode({
        phoneNumber: phone.trim(),
      });
      if (error) {
        setSignInError(landing.phoneError);
        return;
      }
      setView("phoneVerify");
    } catch {
      setSignInError(landing.phoneError);
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePhoneVerify() {
    if (submitting || !code.trim()) return;
    setSignInError(null);
    setSubmitting(true);
    try {
      const { error } = await signIn.phoneCode.verifyCode({
        code: code.trim(),
      });
      if (error || signIn.status !== "complete") {
        setSignInError(landing.signInError);
        return;
      }
      await finalizeSignIn();
    } catch {
      setSignInError(landing.signInError);
    } finally {
      setSubmitting(false);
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
            ) : view === "signIn" ? (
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

                  <View style={s.secondaryRow}>
                    <Pressable
                      onPress={() => switchView("forgot")}
                      hitSlop={8}
                      testID="forgot-password-link"
                    >
                      <Text style={s.secondaryLink}>{landing.forgotLink}</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => switchView("signUp")}
                      hitSlop={8}
                      testID="sign-up-link"
                    >
                      <Text style={s.secondaryLink}>{landing.signUpLink}</Text>
                    </Pressable>
                  </View>

                  {Platform.OS === "ios" || Platform.OS === "android" ? (
                    <>
                      <View style={s.dividerRow}>
                        <View style={s.dividerLine} />
                        <Text style={s.dividerText}>{landing.orDivider}</Text>
                        <View style={s.dividerLine} />
                      </View>

                      {Platform.OS === "ios" ? (
                        <Pressable
                          style={({ pressed }) => [
                            s.ssoButton,
                            busy && s.signInButtonDisabled,
                            pressed && s.signInButtonPressed,
                          ]}
                          onPress={() => handleSSO("oauth_apple")}
                          disabled={busy}
                          testID="sso-apple-button"
                        >
                          <Text style={s.ssoButtonText}>
                            {landing.continueWithApple}
                          </Text>
                        </Pressable>
                      ) : (
                        <>
                          <Pressable
                            style={({ pressed }) => [
                              s.ssoButton,
                              busy && s.signInButtonDisabled,
                              pressed && s.signInButtonPressed,
                            ]}
                            onPress={() => handleSSO("oauth_google")}
                            disabled={busy}
                            testID="sso-google-button"
                          >
                            <Text style={s.ssoButtonText}>
                              {landing.continueWithGoogle}
                            </Text>
                          </Pressable>
                          <Pressable
                            style={({ pressed }) => [
                              s.ssoButton,
                              busy && s.signInButtonDisabled,
                              pressed && s.signInButtonPressed,
                            ]}
                            onPress={() => switchView("phone")}
                            disabled={busy}
                            testID="phone-sign-in-link"
                          >
                            <Text style={s.ssoButtonText}>
                              {landing.phoneSignInLink}
                            </Text>
                          </Pressable>
                        </>
                      )}
                    </>
                  ) : null}
                </View>
              </>
            ) : view === "phone" ? (
              <>
                <Text style={s.subtitle}>{landing.phoneTitle}</Text>
                <View style={s.form}>
                  <Text style={s.label}>{landing.phoneLabel}</Text>
                  <TextInput
                    style={s.input}
                    value={phone}
                    onChangeText={setPhone}
                    placeholder={landing.phonePlaceholder}
                    placeholderTextColor={colors.mutedForeground}
                    keyboardType="phone-pad"
                    autoComplete="tel"
                    onSubmitEditing={handlePhoneSendCode}
                    testID="phone-input"
                  />

                  {signInError ? (
                    <Text style={s.formError} testID="sign-in-error">
                      {signInError}
                    </Text>
                  ) : null}

                  <Pressable
                    style={({ pressed }) => [
                      s.signInButton,
                      (busy || !phone.trim()) && s.signInButtonDisabled,
                      pressed && s.signInButtonPressed,
                    ]}
                    onPress={handlePhoneSendCode}
                    disabled={busy || !phone.trim()}
                    testID="phone-send-code-button"
                  >
                    {busy ? (
                      <ActivityIndicator color={colors.primaryForeground} />
                    ) : (
                      <Text style={s.signInText}>{landing.phoneSendCode}</Text>
                    )}
                  </Pressable>

                  <View style={s.secondaryRow}>
                    <Pressable
                      onPress={resetToSignIn}
                      hitSlop={8}
                      testID="back-to-sign-in-link"
                    >
                      <Text style={s.secondaryLink}>{landing.signInLink}</Text>
                    </Pressable>
                  </View>
                </View>
              </>
            ) : view === "phoneVerify" ? (
              <>
                <Text style={s.subtitle}>{landing.phoneVerifyHint}</Text>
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
                    testID="phone-verify-code-input"
                  />

                  {signInError ? (
                    <Text style={s.formError} testID="sign-in-error">
                      {signInError}
                    </Text>
                  ) : null}

                  <Pressable
                    style={({ pressed }) => [
                      s.signInButton,
                      (busy || !code.trim()) && s.signInButtonDisabled,
                      pressed && s.signInButtonPressed,
                    ]}
                    onPress={handlePhoneVerify}
                    disabled={busy || !code.trim()}
                    testID="phone-verify-button"
                  >
                    {busy ? (
                      <ActivityIndicator color={colors.primaryForeground} />
                    ) : (
                      <Text style={s.signInText}>{landing.verifyButton}</Text>
                    )}
                  </Pressable>

                  <View style={s.secondaryRow}>
                    <Pressable
                      onPress={handlePhoneSendCode}
                      disabled={busy}
                      hitSlop={8}
                      testID="phone-resend-code-link"
                    >
                      <Text style={s.secondaryLink}>{landing.resendCode}</Text>
                    </Pressable>
                    <Pressable onPress={resetToSignIn} hitSlop={8}>
                      <Text style={s.secondaryLink}>{landing.startOver}</Text>
                    </Pressable>
                  </View>
                </View>
              </>
            ) : view === "signUp" ? (
              <>
                <Text style={s.subtitle}>{landing.signUpTitle}</Text>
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
                    testID="signup-email-input"
                  />

                  <Text style={s.label}>{landing.password}</Text>
                  <TextInput
                    style={s.input}
                    value={password}
                    onChangeText={setPassword}
                    placeholder={landing.passwordPlaceholder}
                    placeholderTextColor={colors.mutedForeground}
                    secureTextEntry
                    autoComplete="new-password"
                    onSubmitEditing={handleSignUp}
                    testID="signup-password-input"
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
                    onPress={handleSignUp}
                    disabled={busy || !email.trim() || !password}
                    testID="sign-up-button"
                  >
                    {busy ? (
                      <ActivityIndicator color={colors.primaryForeground} />
                    ) : (
                      <Text style={s.signInText}>{landing.signUpButton}</Text>
                    )}
                  </Pressable>

                  <View style={s.secondaryRow}>
                    <Pressable
                      onPress={() => switchView("signIn")}
                      hitSlop={8}
                      testID="back-to-sign-in-link"
                    >
                      <Text style={s.secondaryLink}>{landing.signInLink}</Text>
                    </Pressable>
                  </View>
                </View>
              </>
            ) : view === "signUpVerify" ? (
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
                    testID="signup-verify-code-input"
                  />

                  {signInError ? (
                    <Text style={s.formError} testID="sign-in-error">
                      {signInError}
                    </Text>
                  ) : null}

                  <Pressable
                    style={({ pressed }) => [
                      s.signInButton,
                      (busy || !code.trim()) && s.signInButtonDisabled,
                      pressed && s.signInButtonPressed,
                    ]}
                    onPress={handleSignUpVerify}
                    disabled={busy || !code.trim()}
                    testID="signup-verify-button"
                  >
                    {busy ? (
                      <ActivityIndicator color={colors.primaryForeground} />
                    ) : (
                      <Text style={s.signInText}>{landing.verifyButton}</Text>
                    )}
                  </Pressable>

                  <View style={s.secondaryRow}>
                    <Pressable
                      onPress={() => signUp?.verifications.sendEmailCode()}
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
            ) : view === "forgot" ? (
              <>
                <Text style={s.subtitle}>{landing.forgotHint}</Text>
                <View style={s.form}>
                  <Text style={s.label}>{landing.forgotTitle}</Text>
                  <TextInput
                    style={s.input}
                    value={email}
                    onChangeText={setEmail}
                    placeholder={landing.emailPlaceholder}
                    placeholderTextColor={colors.mutedForeground}
                    autoCapitalize="none"
                    autoComplete="email"
                    keyboardType="email-address"
                    onSubmitEditing={handleForgotSendCode}
                    testID="forgot-email-input"
                  />

                  {signInError ? (
                    <Text style={s.formError} testID="sign-in-error">
                      {signInError}
                    </Text>
                  ) : null}

                  <Pressable
                    style={({ pressed }) => [
                      s.signInButton,
                      (busy || !email.trim()) && s.signInButtonDisabled,
                      pressed && s.signInButtonPressed,
                    ]}
                    onPress={handleForgotSendCode}
                    disabled={busy || !email.trim()}
                    testID="forgot-send-code-button"
                  >
                    {busy ? (
                      <ActivityIndicator color={colors.primaryForeground} />
                    ) : (
                      <Text style={s.signInText}>
                        {landing.forgotSendButton}
                      </Text>
                    )}
                  </Pressable>

                  <View style={s.secondaryRow}>
                    <Pressable
                      onPress={resetToSignIn}
                      hitSlop={8}
                      testID="back-to-sign-in-link"
                    >
                      <Text style={s.secondaryLink}>{landing.signInLink}</Text>
                    </Pressable>
                  </View>
                </View>
              </>
            ) : (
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
                    testID="forgot-verify-code-input"
                  />

                  <Text style={s.label}>{landing.newPasswordLabel}</Text>
                  <TextInput
                    style={s.input}
                    value={newPassword}
                    onChangeText={setNewPassword}
                    placeholder={landing.newPasswordPlaceholder}
                    placeholderTextColor={colors.mutedForeground}
                    secureTextEntry
                    autoComplete="new-password"
                    onSubmitEditing={handleResetPassword}
                    testID="forgot-new-password-input"
                  />

                  {signInError ? (
                    <Text style={s.formError} testID="sign-in-error">
                      {signInError}
                    </Text>
                  ) : null}

                  <Pressable
                    style={({ pressed }) => [
                      s.signInButton,
                      (busy || !code.trim() || !newPassword) &&
                        s.signInButtonDisabled,
                      pressed && s.signInButtonPressed,
                    ]}
                    onPress={handleResetPassword}
                    disabled={busy || !code.trim() || !newPassword}
                    testID="reset-password-button"
                  >
                    {busy ? (
                      <ActivityIndicator color={colors.primaryForeground} />
                    ) : (
                      <Text style={s.signInText}>
                        {landing.resetPasswordButton}
                      </Text>
                    )}
                  </Pressable>

                  <View style={s.secondaryRow}>
                    <Pressable
                      onPress={() => signIn.resetPasswordEmailCode.sendCode()}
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
                              isActive ? colors.primaryForeground : colors.primaryText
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
      color: colors.primaryText,
      paddingVertical: 6,
    },
    dividerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      marginTop: 20,
      marginBottom: 16,
    },
    dividerLine: {
      flex: 1,
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
    },
    dividerText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    ssoButton: {
      width: "100%",
      minHeight: 48,
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 999,
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: 12,
      paddingHorizontal: 24,
      marginBottom: 10,
    },
    ssoButtonText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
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
      borderColor: colors.primaryBorder,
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
      color: colors.primaryText,
      letterSpacing: 0.5,
    },
    devButtonLabelActive: {
      color: colors.primaryForeground,
    },
    devButtonLao: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.primaryText,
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
