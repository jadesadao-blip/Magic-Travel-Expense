import { useClerk } from "@clerk/expo";
import { Feather } from "@expo/vector-icons";
import {
  getGetCurrentUserQueryKey,
  useGetCurrentUser,
} from "@workspace/api-client-react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useI18n } from "@/i18n";

/**
 * Full-screen "waiting for admin approval" step shown to a signed-in employee
 * whose profile is complete but whose account is still PENDING. Mirrors the web
 * PendingApprovalScreen (`artifacts/expense-tracker/src/App.tsx`): it surfaces
 * the user's name/department, lets them re-check their status, and offers a way
 * out via sign-out. Once an admin activates them, re-checking returns an ACTIVE
 * status and the layout drops them into the tabs.
 */
export default function PendingApprovalGate() {
  const colors = useColors();
  const { t } = useI18n();
  const p = t.pending;
  const insets = useSafeAreaInsets();

  const { data: user, refetch, isFetching } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey(), retry: false },
  });
  const { signOut } = useClerk();

  const s = styles(colors);

  return (
    <View
      style={[
        s.container,
        { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 40 },
      ]}
    >
      <View style={s.inner}>
        <View style={s.iconWrap}>
          <Feather name="clock" size={28} color={colors.primaryText} />
        </View>
        <Text style={s.title}>{p.title}</Text>
        <Text style={s.subtitle}>{p.subtitle}</Text>

        <View style={s.card}>
          <View style={s.statusRow}>
            <View style={s.badge}>
              <Text style={s.badgeText}>!</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.statusHeading}>{p.statusHeading}</Text>
              <Text style={s.detailLine}>
                {p.nameLabel}{" "}
                <Text style={s.detailValue}>{user?.fullName ?? "—"}</Text>
              </Text>
              <Text style={s.detailLine}>
                {p.deptLabel}{" "}
                <Text style={s.detailValue}>{user?.department ?? "—"}</Text>
              </Text>
            </View>
          </View>
          <Text style={s.instructions}>{p.instructions}</Text>
        </View>

        <Pressable
          style={({ pressed }) => [
            s.checkBtn,
            isFetching && s.checkBtnDisabled,
            pressed && { opacity: 0.85 },
          ]}
          onPress={() => refetch()}
          disabled={isFetching}
          testID="pending-check-status-btn"
        >
          {isFetching ? (
            <ActivityIndicator color={colors.primaryForeground} size="small" />
          ) : (
            <>
              <Feather name="refresh-cw" size={18} color={colors.primaryForeground} />
              <Text style={s.checkBtnText}>{p.checkStatus}</Text>
            </>
          )}
        </Pressable>

        <Pressable
          style={({ pressed }) => [s.signOutBtn, pressed && { opacity: 0.7 }]}
          onPress={() => signOut()}
          testID="pending-sign-out-btn"
        >
          <Text style={s.signOutText}>{p.signOut}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function styles(colors: ReturnType<typeof import("@/hooks/useColors").useColors>) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
      justifyContent: "center",
      paddingHorizontal: 20,
    },
    inner: {
      width: "100%",
      maxWidth: 440,
      alignSelf: "center",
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
    statusRow: {
      flexDirection: "row",
      gap: 12,
    },
    badge: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: colors.warningSoft,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 2,
    },
    badgeText: {
      color: colors.warning,
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 15,
    },
    statusHeading: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
      marginBottom: 4,
    },
    detailLine: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      lineHeight: 20,
    },
    detailValue: {
      fontFamily: "NotoSansLao_700Bold",
      color: colors.foreground,
    },
    instructions: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      lineHeight: 18,
      marginTop: 16,
      paddingTop: 14,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    checkBtn: {
      marginTop: 24,
      height: 52,
      borderRadius: colors.radiusInput,
      backgroundColor: colors.primary,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    checkBtnDisabled: {
      opacity: 0.5,
    },
    checkBtnText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.primaryForeground,
    },
    signOutBtn: {
      marginTop: 12,
      height: 44,
      borderRadius: colors.radiusInput,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    signOutText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
    },
  });
}
