import { useClerk } from "@clerk/expo";
import {
  useGetCurrentUser,
  useUpdateCurrentUser,
  getGetCurrentUserQueryKey,
} from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { showConfirm } from "@/utils/alert";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";

const DEPARTMENTS = [
  { value: "President Assistant", label: "President Assistant" },
  { value: "Business Development", label: "Business Development" },
  { value: "Construction 1", label: "Construction 1" },
  { value: "HR and Administration", label: "HR and Administration" },
  { value: "Corporate Affairs", label: "Corporate Affairs" },
  { value: "Infrastructure & Digital Solutions", label: "Infrastructure & Digital Solutions" },
  { value: "Finance", label: "Finance" },
  { value: "Budgeting", label: "Budgeting" },
  { value: "Accounting", label: "Accounting" },
  { value: "Internal Audit", label: "Internal Audit" },
  { value: "Legal", label: "Legal" },
  { value: "Digital studio", label: "Digital studio" },
];

function DepartmentPicker({
  value,
  onChange,
  colors,
}: {
  value: string;
  onChange: (v: string) => void;
  colors: ReturnType<typeof import("@/hooks/useColors").useColors>;
}) {
  const [open, setOpen] = useState(false);
  const selected = DEPARTMENTS.find((d) => d.value === value);
  const s = StyleSheet.create({
    trigger: {
      height: 48,
      backgroundColor: colors.input,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 8,
    },
    triggerText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: selected ? colors.foreground : colors.mutedForeground,
    },
    overlay: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.5)",
      justifyContent: "flex-end",
    },
    sheet: {
      backgroundColor: colors.card,
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
      paddingBottom: 32,
    },
    sheetTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 15,
      color: colors.foreground,
      textAlign: "center",
      paddingVertical: 16,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    option: {
      paddingVertical: 14,
      paddingHorizontal: 20,
      borderBottomWidth: 1,
      borderBottomColor: colors.border + "33",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    optionText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 15,
      color: colors.foreground,
    },
    optionTextSelected: {
      color: colors.primary,
      fontFamily: "NotoSansLao_700Bold",
    },
  });

  return (
    <>
      <TouchableOpacity style={s.trigger} onPress={() => setOpen(true)} activeOpacity={0.7}>
        <Text style={s.triggerText}>
          {selected ? selected.label : "ເລືອກພະແນກ"}
        </Text>
        <Feather name="chevron-down" size={16} color={colors.mutedForeground} />
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.overlay} onPress={() => setOpen(false)}>
          <Pressable style={s.sheet} onPress={(e) => e.stopPropagation()}>
            <Text style={s.sheetTitle}>ເລືອກພະແນກ</Text>
            {DEPARTMENTS.map((d) => {
              const isSelected = d.value === value;
              return (
                <TouchableOpacity
                  key={d.value}
                  style={s.option}
                  onPress={() => {
                    onChange(d.value);
                    setOpen(false);
                  }}
                >
                  <Text style={[s.optionText, isSelected && s.optionTextSelected]}>
                    {d.label}
                  </Text>
                  {isSelected && (
                    <Feather name="check" size={16} color={colors.primary} />
                  )}
                </TouchableOpacity>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

export default function SettingsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { signOut } = useClerk();
  const queryClient = useQueryClient();

  const { data: user, isLoading, isError } = useGetCurrentUser();
  const { mutateAsync: updateUser, isPending } = useUpdateCurrentUser();

  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [department, setDepartment] = useState("");

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  useEffect(() => {
    if (user) {
      setFullName(user.fullName ?? "");
      setPhone(user.phone ?? "");
      setDepartment(user.department ?? "");
    }
  }, [user]);

  const startEdit = () => {
    setFullName(user?.fullName ?? "");
    setPhone(user?.phone ?? "");
    setDepartment(user?.department ?? "");
    setEditing(true);
  };

  const saveEdit = async () => {
    await updateUser({ data: { fullName, phone, department } });
    queryClient.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
    setEditing(false);
  };

  const handleSignOut = () => {
    showConfirm("ອອກຈາກລະບົບ", "ທ່ານແນ່ໃຈບໍ່?", () => signOut(), {
      confirmText: "ອອກ",
      destructive: true,
    });
  };

  const roleLabel = (role: string) => {
    switch (role) {
      case "EMPLOYEE": return "ພະນັກງານ";
      case "PRESIDENT": return "ປະທານ";
      case "FINANCE": return "ການເງິນ";
      default: return role;
    }
  };

  const s = styles(colors);

  if (isLoading) {
    return (
      <View style={[s.loadingContainer, { paddingTop: topPad }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (isError) {
    return (
      <View style={[s.loadingContainer, { paddingTop: topPad }]}>
        <Feather name="wifi-off" size={32} color={colors.mutedForeground} />
        <Text style={{ color: colors.mutedForeground, fontFamily: "NotoSansLao_400Regular", fontSize: 14, marginTop: 12 }}>
          ບໍ່ສາມາດໂຫຼດຂໍ້ມູນໄດ້
        </Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{
        paddingTop: topPad + 16,
        paddingBottom: bottomPad + 100,
        paddingHorizontal: 20,
      }}
    >
      <Text style={s.screenTitle}>ໂປຣໄຟລ໌</Text>

      <View style={s.card}>
        <View style={s.avatarRow}>
          <View style={s.avatar}>
            <Text style={s.avatarText}>
              {(user?.fullName ?? "?").charAt(0).toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.userName}>{user?.fullName}</Text>
            <Text style={s.userEmail}>{user?.email}</Text>
          </View>
          <Pressable onPress={startEdit} style={s.editBtn}>
            <Feather name="edit-2" size={16} color={colors.primary} />
          </Pressable>
        </View>

        <View style={s.divider} />

        <View style={s.infoRow}>
          <Text style={s.infoLabel}>ລະຫັດພະນັກງານ</Text>
          <Text style={s.infoValue}>{user?.employeeCode ?? "—"}</Text>
        </View>
        <View style={s.infoRow}>
          <Text style={s.infoLabel}>ເບີໂທ</Text>
          <Text style={s.infoValue}>{user?.phone ?? "—"}</Text>
        </View>
        <View style={s.infoRow}>
          <Text style={s.infoLabel}>ພະແນກ</Text>
          <Text style={s.infoValue}>{user?.department ?? "—"}</Text>
        </View>
        <View style={s.infoRow}>
          <Text style={s.infoLabel}>ບົດບາດ</Text>
          <View style={s.roleBadge}>
            <Text style={s.roleBadgeText}>{roleLabel(user?.role ?? "")}</Text>
          </View>
        </View>
      </View>

      {editing && (
        <View style={s.card}>
          <Text style={s.sectionTitle}>ແກ້ໄຂຂໍ້ມູນ</Text>

          <Text style={s.fieldLabel}>ຊື່ ແລະ ນາມສະກຸນ</Text>
          <TextInput
            style={s.input}
            value={fullName}
            onChangeText={setFullName}
            placeholder="ຊື່ເຕັມ"
            placeholderTextColor={colors.mutedForeground}
          />

          <Text style={s.fieldLabel}>ເບີໂທລະສັບ</Text>
          <TextInput
            style={s.input}
            value={phone}
            onChangeText={setPhone}
            placeholder="ເຊັ່ນ: +856 20 XXXX XXXX"
            placeholderTextColor={colors.mutedForeground}
            keyboardType="phone-pad"
          />

          <Text style={s.fieldLabel}>ພະແນກ</Text>
          <DepartmentPicker value={department} onChange={setDepartment} colors={colors} />

          <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
            <Pressable
              style={({ pressed }) => [s.cancelBtn, pressed && { opacity: 0.7 }]}
              onPress={() => setEditing(false)}
            >
              <Text style={s.cancelBtnText}>ຍົກເລີກ</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [s.saveBtn, pressed && { opacity: 0.8 }, { flex: 1 }]}
              onPress={saveEdit}
              disabled={isPending}
            >
              {isPending ? (
                <ActivityIndicator color={colors.primaryForeground} size="small" />
              ) : (
                <Text style={s.saveBtnText}>ບັນທຶກ</Text>
              )}
            </Pressable>
          </View>
        </View>
      )}

      <Pressable
        style={({ pressed }) => [s.signOutBtn, pressed && { opacity: 0.8 }]}
        onPress={handleSignOut}
      >
        <Feather name="log-out" size={18} color={colors.destructive} />
        <Text style={s.signOutText}>ອອກຈາກລະບົບ</Text>
      </Pressable>
    </ScrollView>
  );
}

function styles(colors: ReturnType<typeof import("@/hooks/useColors").useColors>) {
  return StyleSheet.create({
    loadingContainer: {
      flex: 1,
      backgroundColor: colors.background,
      alignItems: "center",
      justifyContent: "center",
    },
    screenTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 26,
      color: colors.foreground,
      marginBottom: 20,
    },
    card: {
      backgroundColor: colors.card,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      marginBottom: 16,
    },
    avatarRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    avatar: {
      width: 48,
      height: 48,
      borderRadius: colors.radius,
      backgroundColor: colors.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 20,
      color: colors.primaryForeground,
    },
    userName: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.foreground,
    },
    userEmail: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    editBtn: { padding: 8 },
    divider: { height: 1, backgroundColor: colors.border, marginVertical: 12 },
    infoRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: 8,
    },
    infoLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
    },
    infoValue: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    roleBadge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      backgroundColor: colors.accent,
      borderRadius: 2,
      borderWidth: 1,
      borderColor: colors.primary,
    },
    roleBadgeText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.primary,
    },
    sectionTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 15,
      color: colors.foreground,
      marginBottom: 12,
    },
    fieldLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      marginBottom: 4,
    },
    input: {
      height: 48,
      backgroundColor: colors.input,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      color: colors.foreground,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      marginBottom: 8,
    },
    cancelBtn: {
      height: 44,
      backgroundColor: colors.secondary,
      borderRadius: colors.radius,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 20,
    },
    cancelBtnText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    saveBtn: {
      height: 44,
      backgroundColor: colors.primary,
      borderRadius: colors.radius,
      alignItems: "center",
      justifyContent: "center",
    },
    saveBtnText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.primaryForeground,
    },
    signOutBtn: {
      height: 52,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      backgroundColor: colors.card,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      marginTop: 8,
    },
    signOutText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 15,
      color: colors.destructive,
    },
  });
}
