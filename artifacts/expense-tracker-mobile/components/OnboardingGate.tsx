import { Feather } from "@expo/vector-icons";
import {
  ApiError,
  getGetCurrentUserQueryKey,
  useGetCurrentUser,
  useUpdateCurrentUser,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DepartmentPicker } from "@/components/DepartmentPicker";
import { useColors } from "@/hooks/useColors";
import { useI18n } from "@/i18n";
import { showAlert } from "@/utils/alert";

/**
 * Auto-provisioned users start with a placeholder name; they must not be able
 * to slip past the onboarding gate. Kept byte-identical to the web value in
 * `artifacts/expense-tracker/src/App.tsx`.
 */
const ONBOARDING_PLACEHOLDER = "ຜູ້ໃຊ້ໃໝ່";

/**
 * Department marker for external/personal accounts. Must stay in sync with
 * EXTERNAL_DEPT in the API server (constants/external.ts) and the web
 * onboarding page (`artifacts/expense-tracker/src/pages/onboarding.tsx`).
 */
const EXTERNAL_DEPT = "ບຸກຄົນພາຍນອກ";

type AccountType = "EMPLOYEE" | "EXTERNAL";

/**
 * Mirrors the web `needsOnboarding` (App.tsx): a user must supply a real name,
 * and — unless they are the President, who sits above all departments — a
 * department, before they can use the app.
 */
export function needsOnboarding(user: {
  fullName?: string | null;
  department?: string | null;
  role?: string | null;
}): boolean {
  const nameMissing = !user.fullName || user.fullName === ONBOARDING_PLACEHOLDER;
  if (user.role === "PRESIDENT") {
    return nameMissing;
  }
  return !user.department || nameMissing;
}

/**
 * Full-screen, non-dismissable profile setup step shown to signed-in users
 * whose profile is incomplete. Completing it calls PATCH /me, which the server
 * uses to auto-activate the user (name + department, or name alone for a
 * President). Mirrors the web OnboardingGuard + onboarding page.
 */
export default function OnboardingGate() {
  const colors = useColors();
  const { t } = useI18n();
  const strings = t.onboarding;
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  const { data: user } = useGetCurrentUser();
  const { mutateAsync: updateUser, isPending } = useUpdateCurrentUser();

  const [accountType, setAccountType] = useState<AccountType | null>(null);
  const [fullName, setFullName] = useState("");
  const [department, setDepartment] = useState("");

  // The President sits above all departments, so they are never asked to
  // pick one — providing a name is enough to complete onboarding. They also
  // skip the account-type choice: a President is always an employee.
  const isPresident = user?.role === "PRESIDENT";

  useEffect(() => {
    if (user) {
      setFullName(user.fullName === ONBOARDING_PLACEHOLDER ? "" : (user.fullName ?? ""));
      setDepartment(user.department && user.department !== EXTERNAL_DEPT ? user.department : "");
    }
  }, [user]);

  const effectiveType: AccountType | null = isPresident ? "EMPLOYEE" : accountType;
  const isExternalChoice = effectiveType === "EXTERNAL";

  const canSave =
    fullName.trim().length > 0 && (isPresident || isExternalChoice || !!department);

  const handleSave = async () => {
    if (!fullName.trim()) {
      showAlert(strings.nameRequired);
      return;
    }
    if (!isPresident && !isExternalChoice && !department) {
      showAlert(strings.departmentRequired);
      return;
    }
    try {
      const updated = await updateUser({
        data: isPresident
          ? { fullName: fullName.trim() }
          : isExternalChoice
            ? { fullName: fullName.trim(), department: EXTERNAL_DEPT }
            : { fullName: fullName.trim(), department },
      });
      queryClient.setQueryData(getGetCurrentUserQueryKey(), updated);
      queryClient.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
    } catch (err) {
      console.error("[OnboardingGate] save failed:", err);
      // Distinguish a reachable-but-failing server (ApiError carries an HTTP
      // status) from a connectivity/offline failure (fetch rejects with a
      // TypeError before any response). The user keeps everything they typed —
      // fullName/department live in local state and are untouched here — so the
      // Save button simply re-enables and they can retry.
      const isServerError = err instanceof ApiError;
      showAlert(
        strings.saveFailedTitle,
        isServerError ? strings.saveFailedServer : strings.saveFailedNetwork,
      );
    }
  };

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const s = styles(colors);

  // Step 1: account-type choice (skipped for the President).
  if (effectiveType === null) {
    return (
      <View style={s.container}>
        <ScrollView
          contentContainerStyle={[s.content, { paddingTop: topPad + 40, paddingBottom: insets.bottom + 40 }]}
          showsVerticalScrollIndicator={false}
        >
          <View style={s.iconWrap}>
            <Feather name="user-check" size={28} color={colors.primaryText} />
          </View>
          <Text style={s.title}>{strings.accountTypeTitle}</Text>
          <Text style={s.subtitle}>{strings.accountTypeSubtitle}</Text>

          <Pressable
            style={({ pressed }) => [s.choiceCard, pressed && { opacity: 0.85 }]}
            onPress={() => setAccountType("EMPLOYEE")}
            testID="onboarding-choose-employee"
          >
            <View style={[s.choiceIconWrap, { backgroundColor: colors.primarySoft }]}>
              <Feather name="briefcase" size={20} color={colors.primaryText} />
            </View>
            <View style={s.choiceTextWrap}>
              <Text style={s.choiceTitle}>{strings.employeeOption}</Text>
              <Text style={s.choiceDesc}>{strings.employeeOptionDesc}</Text>
            </View>
            <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
          </Pressable>

          <Pressable
            style={({ pressed }) => [s.choiceCard, pressed && { opacity: 0.85 }]}
            onPress={() => setAccountType("EXTERNAL")}
            testID="onboarding-choose-external"
          >
            <View style={[s.choiceIconWrap, { backgroundColor: colors.warningSoft }]}>
              <Feather name="user" size={20} color={colors.warning} />
            </View>
            <View style={s.choiceTextWrap}>
              <Text style={s.choiceTitle}>{strings.externalOption}</Text>
              <Text style={s.choiceDesc}>{strings.externalOptionDesc}</Text>
            </View>
            <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={s.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={[s.content, { paddingTop: topPad + 40, paddingBottom: insets.bottom + 40 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={s.iconWrap}>
          <Feather name="user-check" size={28} color={colors.primaryText} />
        </View>
        <Text style={s.title}>{strings.title}</Text>
        <Text style={s.subtitle}>{strings.subtitle}</Text>

        <View style={s.card}>
          {!isPresident && (
            <Pressable
              style={({ pressed }) => [s.backBtn, pressed && { opacity: 0.7 }]}
              onPress={() => setAccountType(null)}
              testID="onboarding-back"
            >
              <Feather name="chevron-left" size={14} color={colors.mutedForeground} />
              <Text style={s.backBtnText}>
                {strings.backToAccountType}
                {" — "}
                <Text style={s.backBtnTypeText}>
                  {isExternalChoice ? strings.externalOption : strings.employeeOption}
                </Text>
              </Text>
            </Pressable>
          )}

          <Text style={s.fieldLabel}>{strings.fullNameLabel}</Text>
          <TextInput
            style={s.input}
            value={fullName}
            onChangeText={setFullName}
            placeholder={strings.fullNamePlaceholder}
            placeholderTextColor={colors.mutedForeground}
            testID="onboarding-fullname-input"
          />

          {!isPresident && !isExternalChoice && (
            <>
              <View style={{ height: 14 }} />
              <Text style={s.fieldLabel}>{strings.departmentLabel}</Text>
              <DepartmentPicker value={department} onChange={setDepartment} colors={colors} />
            </>
          )}

          <Pressable
            style={({ pressed }) => [
              s.saveBtn,
              (!canSave || isPending) && s.saveBtnDisabled,
              pressed && { opacity: 0.85 },
            ]}
            onPress={handleSave}
            disabled={!canSave || isPending}
            testID="onboarding-save-btn"
          >
            {isPending ? (
              <ActivityIndicator color={colors.primaryForeground} size="small" />
            ) : (
              <>
                <Feather name="check-circle" size={18} color={colors.primaryForeground} />
                <Text style={s.saveBtnText}>{strings.saveAndContinue}</Text>
              </>
            )}
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function styles(colors: ReturnType<typeof import("@/hooks/useColors").useColors>) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    content: {
      flexGrow: 1,
      justifyContent: "center",
      paddingHorizontal: 20,
    },
    iconWrap: {
      alignSelf: "center",
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: colors.primarySoft,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 16,
    },
    title: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 22,
      color: colors.foreground,
      textAlign: "center",
    },
    subtitle: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
      textAlign: "center",
      marginTop: 6,
      marginBottom: 24,
    },
    card: {
      backgroundColor: colors.card,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 20,
    },
    choiceCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: 14,
      backgroundColor: colors.card,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 18,
      marginBottom: 12,
    },
    choiceIconWrap: {
      width: 44,
      height: 44,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    },
    choiceTextWrap: {
      flex: 1,
      minWidth: 0,
    },
    choiceTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
    },
    choiceDesc: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 2,
      lineHeight: 18,
    },
    backBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      marginBottom: 16,
      alignSelf: "flex-start",
    },
    backBtnText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    backBtnTypeText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 12,
      color: colors.foreground,
    },
    fieldLabel: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 13,
      color: colors.foreground,
      marginBottom: 8,
    },
    input: {
      height: 48,
      backgroundColor: colors.input,
      borderRadius: colors.radiusInput,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.foreground,
    },
    saveBtn: {
      marginTop: 24,
      height: 52,
      borderRadius: colors.radiusInput,
      backgroundColor: colors.primary,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    saveBtnDisabled: {
      opacity: 0.5,
    },
    saveBtnText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.primaryForeground,
    },
  });
}
