import { useClerk } from "@clerk/expo";
import {
  useGetCurrentUser,
  useUpdateCurrentUser,
  useRequestUploadUrl,
  getGetCurrentUserQueryKey,
  customFetch,
} from "@workspace/api-client-react";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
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
import { showAlert, showConfirm, showMenu } from "@/utils/alert";
import UserAvatar from "@/components/UserAvatar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { SkeletonBone } from "@/components/SkeletonBone";
import { DepartmentPicker } from "@/components/DepartmentPicker";
import { useI18n } from "@/i18n";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useTheme } from "@/theme/ThemeProvider";

type SettingsStrings = ReturnType<typeof useI18n>["t"]["settings"];

function genderOptions(settings: SettingsStrings) {
  return [
    { value: "MALE", label: settings.genderMale },
    { value: "FEMALE", label: settings.genderFemale },
    { value: "UNSPECIFIED", label: settings.genderUnspecified },
  ];
}

function genderLabel(value: string | null | undefined, settings: SettingsStrings) {
  return genderOptions(settings).find((g) => g.value === value)?.label ?? "—";
}

function genderTitle(value: string | null | undefined, settings: SettingsStrings) {
  if (value === "MALE") return settings.honorificMale;
  if (value === "FEMALE") return settings.honorificFemale;
  return null;
}

function GenderPicker({
  value,
  onChange,
  colors,
}: {
  value: string;
  onChange: (v: string) => void;
  colors: ReturnType<typeof import("@/hooks/useColors").useColors>;
}) {
  const settings = useI18n().t.settings;
  const GENDER_OPTIONS = genderOptions(settings);
  const [open, setOpen] = useState(false);
  const selected = GENDER_OPTIONS.find((g) => g.value === value);
  const s = StyleSheet.create({
    trigger: {
      height: 48,
      backgroundColor: colors.input,
      borderRadius: colors.radiusInput,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    triggerText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: selected ? colors.foreground : colors.mutedForeground,
    },
    overlay: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: "flex-end",
    },
    sheet: {
      backgroundColor: colors.card,
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
      paddingBottom: 32,
      maxHeight: "70%",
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
      color: colors.primaryText,
      fontFamily: "NotoSansLao_700Bold",
    },
  });

  return (
    <>
      <TouchableOpacity style={s.trigger} onPress={() => setOpen(true)} activeOpacity={0.7} testID="edit-gender-trigger">
        <Text style={s.triggerText}>
          {selected ? selected.label : settings.selectGender}
        </Text>
        <Feather name="chevron-down" size={16} color={colors.mutedForeground} />
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.overlay} onPress={() => setOpen(false)}>
          <Pressable style={s.sheet} onPress={(e) => e.stopPropagation()}>
            <Text style={s.sheetTitle}>{settings.selectGender}</Text>
            {GENDER_OPTIONS.map((g) => {
              const isSelected = g.value === value;
              return (
                <TouchableOpacity
                  key={g.value}
                  style={s.option}
                  onPress={() => {
                    onChange(g.value);
                    setOpen(false);
                  }}
                >
                  <Text style={[s.optionText, isSelected && s.optionTextSelected]}>
                    {g.label}
                  </Text>
                  {isSelected && (
                    <Feather name="check" size={16} color={colors.primaryText} />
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
  const { t, lang, toggle } = useI18n();
  const { mode: themeMode, setMode: setThemeMode } = useTheme();
  const settings = t.settings;
  const insets = useSafeAreaInsets();
  const { signOut } = useClerk();
  const queryClient = useQueryClient();
  const router = useRouter();

  const { data: user, isLoading, isError } = useGetCurrentUser();
  const { mutateAsync: updateUser, isPending } = useUpdateCurrentUser();
  const { mutateAsync: requestUpload } = useRequestUploadUrl();

  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);

  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [department, setDepartment] = useState("");
  const [gender, setGender] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [nickName, setNickName] = useState("");

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  useEffect(() => {
    if (user) {
      setFullName(user.fullName ?? "");
      setPhone(user.phone ?? "");
      setDepartment(user.department ?? "");
      setGender(user.gender ?? "");
      setFirstName(user.firstName ?? "");
      setLastName(user.lastName ?? "");
      setNickName(user.nickName ?? "");
    }
  }, [user]);

  const isFinance =
    user?.role === "FINANCE" || user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  // The President sits above all departments, so they are never asked to pick
  // one — providing a name is enough for the server to auto-activate them.
  // This mirrors the web onboarding flow against the same PATCH /me endpoint.
  const isPresident = user?.role === "PRESIDENT";

  const startEdit = () => {
    setFullName(user?.fullName ?? "");
    setPhone(user?.phone ?? "");
    setDepartment(user?.department ?? "");
    setGender(user?.gender ?? "");
    setFirstName(user?.firstName ?? "");
    setLastName(user?.lastName ?? "");
    setNickName(user?.nickName ?? "");
    setEditing(true);
  };

  const saveEdit = async () => {
    await updateUser({
      data: {
        fullName,
        phone,
        gender: gender || undefined,
        firstName: firstName.trim() ? firstName.trim() : null,
        lastName: lastName.trim() ? lastName.trim() : null,
        nickName: nickName.trim() ? nickName.trim() : null,
        // A President never picks a department, so omit it from the payload.
        ...(isPresident ? {} : { department }),
      },
    });
    queryClient.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
    setEditing(false);
  };

  const handlePickAvatar = () => {
    showMenu(settings.photoSourceTitle, undefined, [
      { text: settings.takePhoto, onPress: () => pickAvatarFrom("camera") },
      { text: settings.chooseFromGallery, onPress: () => pickAvatarFrom("gallery") },
      { text: settings.cancel, style: "cancel" },
    ]);
  };

  const pickAvatarFrom = async (source: "camera" | "gallery") => {
    let result: ImagePicker.ImagePickerResult;
    if (source === "camera") {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        showAlert(settings.cameraPermissionTitle, settings.cameraPermissionMessage);
        return;
      }
      result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.8,
      });
    } else {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showAlert(settings.cameraPermissionTitle, settings.galleryPermissionMessage);
        return;
      }
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.8,
      });
    }
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    const uri = asset.uri;
    const mimeType = asset.mimeType ?? "image/jpeg";

    setAvatarPreview(uri);
    setAvatarUploading(true);
    try {
      const fileResp = await fetch(uri);
      const blob = await fileResp.blob();
      const fileName = uri.split("/").pop() ?? "avatar.jpg";
      const { uploadURL, objectPath } = await requestUpload({
        data: { name: fileName, size: blob.size, contentType: mimeType },
      });
      await fetch(uploadURL, {
        method: "PUT",
        body: blob,
        headers: { "Content-Type": mimeType },
      });
      await customFetch("/me/avatar", {
        method: "POST",
        body: JSON.stringify({ objectPath }),
      });
      await queryClient.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
      showAlert(settings.photoSaved);
    } catch {
      setAvatarPreview(null);
      showAlert(settings.uploadFailed);
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleSignOut = () => {
    showConfirm(settings.signOut, settings.signOutMessage, () => signOut(), {
      confirmText: settings.signOutConfirm,
      destructive: true,
    });
  };

  const roleLabel = (role: string) => {
    switch (role) {
      case "EMPLOYEE": return settings.roleEmployee;
      case "MANAGER": return settings.roleManager;
      case "PRESIDENT": return settings.rolePresident;
      case "FINANCE": return settings.roleFinance;
      case "ADMIN": return settings.roleAdmin;
      case "SUPER_ADMIN": return settings.roleSuperAdmin;
      default: return role;
    }
  };

  const s = styles(colors);

  if (isLoading) {
    return (
      <View style={[s.container, { paddingTop: topPad }]}>
        <View style={s.topBar}>
          <Text style={s.title}>{settings.profileTitle}</Text>
        </View>
        <View style={{ paddingHorizontal: 16 }}>
          <View style={[s.profileCard, { gap: 10 }]}>
            <SkeletonBone height={80} width={80} style={{ borderRadius: 40 }} />
            <SkeletonBone height={18} width={140} />
            <SkeletonBone height={13} width={180} />
            <SkeletonBone height={24} width={120} style={{ borderRadius: 999 }} />
          </View>
          <SkeletonBone height={12} width={120} style={{ marginTop: 20, marginBottom: 8, marginLeft: 4 }} />
          <View style={s.card}>
            {Array.from({ length: 4 }).map((_, i) => (
              <View key={i} style={s.infoRow}>
                <SkeletonBone height={14} width="35%" />
                <SkeletonBone height={14} width="40%" />
              </View>
            ))}
          </View>
        </View>
      </View>
    );
  }

  if (isError) {
    return (
      <View style={[s.loadingContainer, { paddingTop: topPad }]}>
        <Feather name="wifi-off" size={32} color={colors.mutedForeground} />
        <Text style={s.errorText}>{settings.loadError}</Text>
      </View>
    );
  }

  return (
    <View style={[s.container, { paddingTop: topPad }]}>
      <View style={s.topBar}>
        <Text style={s.title}>{settings.profileTitle}</Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: bottomPad + 100,
          paddingHorizontal: 16,
        }}
      >
        <View style={s.profileCard}>
          <View style={s.avatarWrap}>
            <UserAvatar
              userId={user?.id}
              name={user?.fullName ?? "?"}
              hasAvatar={!!user?.avatarUrl}
              previewUri={avatarPreview}
              size={80}
            />
            <Pressable
              style={({ pressed }) => [s.cameraBtn, pressed && { opacity: 0.85 }]}
              onPress={handlePickAvatar}
              disabled={avatarUploading}
              testID="profile-avatar-upload"
            >
              {avatarUploading ? (
                <ActivityIndicator size="small" color={colors.primaryForeground} />
              ) : (
                <Feather name="camera" size={14} color={colors.primaryForeground} />
              )}
            </Pressable>
          </View>
          <Text style={s.userName} testID="profile-header-name">
            {genderTitle(user?.gender, settings) ? (
              <Text style={s.userNameMuted}>{genderTitle(user?.gender, settings)} </Text>
            ) : null}
            {user?.fullName ?? "—"}
            {user?.nickName ? (
              <Text style={s.userNameMuted}> ({user.nickName})</Text>
            ) : null}
          </Text>
          <Text style={s.userEmail}>{user?.email ?? ""}</Text>
          <View style={s.metaRow}>
            <View style={s.roleBadge}>
              <Text style={s.roleBadgeText}>{roleLabel(user?.role ?? "")}</Text>
            </View>
            <View style={s.onlinePill}>
              <View style={s.onlinePillDot} />
              <Text style={s.onlinePillText}>{settings.online}</Text>
            </View>
          </View>
          {!!user?.department && (
            <Text style={s.deptText}>{user.department}</Text>
          )}
        </View>

        <Text style={s.sectionLabel}>{settings.accountSection}</Text>
        <View style={s.card}>
          <View style={s.infoRow}>
            <Text style={s.infoLabel}>{settings.employeeCode}</Text>
            <Text style={s.infoValue}>{user?.employeeCode ?? "—"}</Text>
          </View>
          <View style={s.divider} />
          <Pressable style={s.infoRowTap} onPress={startEdit} testID="edit-gender-row">
            <Text style={s.infoLabel}>{settings.genderLabel}</Text>
            <View style={s.infoValueWrap}>
              <Text style={s.infoValue} numberOfLines={1}>{genderLabel(user?.gender, settings)}</Text>
              <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
            </View>
          </Pressable>
          <View style={s.divider} />
          <Pressable style={s.infoRowTap} onPress={startEdit} testID="edit-name-row">
            <Text style={s.infoLabel}>{settings.fullNameLabel}</Text>
            <View style={s.infoValueWrap}>
              <Text style={s.infoValue} numberOfLines={1}>{user?.fullName ?? "—"}</Text>
              <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
            </View>
          </Pressable>
          <View style={s.divider} />
          <Pressable style={s.infoRowTap} onPress={startEdit} testID="edit-firstname-row">
            <Text style={s.infoLabel}>{settings.firstNameLabel}</Text>
            <View style={s.infoValueWrap}>
              <Text style={s.infoValue} numberOfLines={1}>{user?.firstName ?? "—"}</Text>
              <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
            </View>
          </Pressable>
          <View style={s.divider} />
          <Pressable style={s.infoRowTap} onPress={startEdit} testID="edit-lastname-row">
            <Text style={s.infoLabel}>{settings.lastNameLabel}</Text>
            <View style={s.infoValueWrap}>
              <Text style={s.infoValue} numberOfLines={1}>{user?.lastName ?? "—"}</Text>
              <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
            </View>
          </Pressable>
          <View style={s.divider} />
          <Pressable style={s.infoRowTap} onPress={startEdit} testID="edit-nickname-row">
            <Text style={s.infoLabel}>{settings.nickNameLabel}</Text>
            <View style={s.infoValueWrap}>
              <Text style={s.infoValue} numberOfLines={1}>{user?.nickName ?? "—"}</Text>
              <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
            </View>
          </Pressable>
          <View style={s.divider} />
          <Pressable style={s.infoRowTap} onPress={startEdit} testID="edit-phone-row">
            <Text style={s.infoLabel}>{settings.phoneLabel}</Text>
            <View style={s.infoValueWrap}>
              <Text style={s.infoValue} numberOfLines={1}>{user?.phone ?? "—"}</Text>
              <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
            </View>
          </Pressable>
          <View style={s.divider} />
          <Pressable style={s.infoRowTap} onPress={startEdit} testID="edit-department-row">
            <Text style={s.infoLabel}>{settings.departmentLabel}</Text>
            <View style={s.infoValueWrap}>
              <Text style={s.infoValue} numberOfLines={1}>{user?.department ?? "—"}</Text>
              <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
            </View>
          </Pressable>
        </View>

        {isFinance && (
          <>
            <Text style={s.sectionLabel}>{settings.reports}</Text>
            <View style={s.card}>
              <Pressable
                style={({ pressed }) => [s.reportRow, pressed && { opacity: 0.7 }]}
                onPress={() => router.push("/batch-export" as never)}
                testID="export-excel-row"
              >
                <View style={s.reportIcon}>
                  <Feather name="file-text" size={18} color={colors.primaryText} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.reportTitle}>{settings.exportExcel}</Text>
                  <Text style={s.reportSub}>{settings.exportExcelSub}</Text>
                </View>
                <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
              </Pressable>
            </View>
          </>
        )}

        <Text style={s.sectionLabel}>{settings.settingsSection}</Text>
        <View style={s.card}>
          <View style={s.settingRow}>
            <View style={[s.settingIcon, { backgroundColor: colors.primarySoft }]}>
              <Feather name="bell" size={17} color={colors.primaryText} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.settingTitle}>{settings.notifications}</Text>
              <Text style={s.settingSub}>{settings.notificationsSub}</Text>
            </View>
            <View style={s.soonBadge}>
              <Text style={s.soonText}>{settings.comingSoon}</Text>
            </View>
          </View>
          <View style={s.divider} />
          <Pressable
            style={({ pressed }) => [s.settingRow, pressed && { opacity: 0.6 }]}
            onPress={toggle}
            testID="language-toggle"
          >
            <View style={[s.settingIcon, { backgroundColor: colors.primarySoft }]}>
              <Feather name="globe" size={17} color={colors.primaryText} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.settingTitle}>{settings.language}</Text>
            </View>
            <Text style={s.settingValue}>
              {lang === "lo" ? settings.languageLao : settings.languageEnglish}
            </Text>
            <Feather
              name="chevron-right"
              size={16}
              color={colors.mutedForeground}
              style={{ marginLeft: 4 }}
            />
          </Pressable>
          <View style={s.divider} />
          <View style={s.settingRow}>
            <View style={[s.settingIcon, { backgroundColor: colors.primarySoft }]}>
              <Feather name="sun" size={17} color={colors.primaryText} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.settingTitle}>{settings.appearance}</Text>
            </View>
          </View>
          <SegmentedControl
            testID="appearance-control"
            style={s.appearanceControl}
            value={themeMode}
            onChange={setThemeMode}
            options={[
              { value: "system", label: settings.appearanceSystem, testID: "appearance-system" },
              { value: "light", label: settings.appearanceLight, testID: "appearance-light" },
              { value: "dark", label: settings.appearanceDark, testID: "appearance-dark" },
            ]}
          />
          <View style={s.divider} />
          <View style={s.settingRow}>
            <View style={[s.settingIcon, { backgroundColor: colors.primarySoft }]}>
              <Feather name="lock" size={17} color={colors.primaryText} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.settingTitle}>{settings.security}</Text>
              <Text style={s.settingSub}>{settings.securitySub}</Text>
            </View>
            <View style={s.soonBadge}>
              <Text style={s.soonText}>{settings.comingSoon}</Text>
            </View>
          </View>
        </View>

        <Pressable
          style={({ pressed }) => [s.signOutBtn, pressed && { opacity: 0.8 }]}
          onPress={handleSignOut}
          testID="sign-out-btn"
        >
          <Feather name="log-out" size={18} color={colors.destructive} />
          <Text style={s.signOutText}>{settings.signOut}</Text>
        </Pressable>
      </ScrollView>

      <Modal
        visible={editing}
        transparent
        animationType="slide"
        onRequestClose={() => setEditing(false)}
        statusBarTranslucent
      >
        <KeyboardAvoidingView
          style={{ flex: 1, minWidth: 0 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <Pressable
            style={s.editOverlay}
            onPress={() => setEditing(false)}
          />
          <View style={[s.editSheet, { paddingBottom: insets.bottom + 16 }]}>
            <View style={s.grabber} />
            <Text style={s.sheetTitle}>{settings.editTitle}</Text>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={{ maxHeight: 380 }}
            >
            <Text style={s.fieldLabel}>{settings.genderLabel}</Text>
            <GenderPicker value={gender} onChange={setGender} colors={colors} />
            <View style={{ height: 14 }} />

            <Text style={s.fieldLabel}>{settings.firstNameLabel}</Text>
            <TextInput
              style={s.input}
              value={firstName}
              onChangeText={setFirstName}
              placeholder={settings.firstNamePlaceholder}
              placeholderTextColor={colors.mutedForeground}
              testID="edit-firstname-input"
            />

            <Text style={s.fieldLabel}>{settings.lastNameLabel}</Text>
            <TextInput
              style={s.input}
              value={lastName}
              onChangeText={setLastName}
              placeholder={settings.lastNamePlaceholder}
              placeholderTextColor={colors.mutedForeground}
              testID="edit-lastname-input"
            />

            <Text style={s.fieldLabel}>{settings.nickNameLabel}</Text>
            <TextInput
              style={s.input}
              value={nickName}
              onChangeText={setNickName}
              placeholder={settings.nickNamePlaceholder}
              placeholderTextColor={colors.mutedForeground}
              testID="edit-nickname-input"
            />

            <Text style={s.fieldLabel}>{settings.fullNameLabel}</Text>
            <TextInput
              style={s.input}
              value={fullName}
              onChangeText={setFullName}
              placeholder={settings.fullNamePlaceholder}
              placeholderTextColor={colors.mutedForeground}
              testID="edit-fullname-input"
            />

            <Text style={s.fieldLabel}>{settings.phoneInputLabel}</Text>
            <TextInput
              style={s.input}
              value={phone}
              onChangeText={setPhone}
              placeholder={settings.phonePlaceholder}
              placeholderTextColor={colors.mutedForeground}
              keyboardType="phone-pad"
              testID="edit-phone-input"
            />

            {!isPresident && (
              <>
                <Text style={s.fieldLabel}>{settings.departmentLabel}</Text>
                <DepartmentPicker value={department} onChange={setDepartment} colors={colors} />
                <View style={{ height: 4 }} />
              </>
            )}
            </ScrollView>

            <View style={s.editActions}>
              <Pressable
                style={({ pressed }) => [s.cancelBtn, pressed && { opacity: 0.7 }]}
                onPress={() => setEditing(false)}
              >
                <Text style={s.cancelBtnText}>{settings.cancel}</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [s.saveBtn, pressed && { opacity: 0.8 }, { flex: 1 }]}
                onPress={saveEdit}
                disabled={isPending}
                testID="save-profile-btn"
              >
                {isPending ? (
                  <ActivityIndicator color={colors.primaryForeground} size="small" />
                ) : (
                  <Text style={s.saveBtnText}>{settings.save}</Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

function styles(colors: ReturnType<typeof import("@/hooks/useColors").useColors>) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    loadingContainer: {
      flex: 1,
      backgroundColor: colors.background,
      alignItems: "center",
      justifyContent: "center",
    },
    errorText: {
      color: colors.mutedForeground,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      marginTop: 12,
    },
    topBar: {
      paddingHorizontal: 16,
      paddingBottom: 12,
    },
    title: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 26,
      color: colors.foreground,
    },
    profileCard: {
      alignItems: "center",
      paddingVertical: 24,
      paddingHorizontal: 16,
      marginTop: 4,
      backgroundColor: colors.card,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.border,
    },
    avatarWrap: {
      marginBottom: 12,
    },
    avatar: {
      width: 80,
      height: 80,
      borderRadius: 40,
      backgroundColor: colors.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    onlineDot: {
      position: "absolute",
      bottom: 2,
      right: 2,
      width: 18,
      height: 18,
      borderRadius: 9,
      backgroundColor: colors.success,
      borderWidth: 3,
      borderColor: colors.card,
    },
    cameraBtn: {
      position: "absolute",
      bottom: -2,
      right: -2,
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: colors.primary,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 2,
      borderColor: colors.card,
    },
    avatarText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 32,
      color: colors.primaryForeground,
    },
    userName: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 18,
      color: colors.foreground,
    },
    userNameMuted: {
      fontFamily: "NotoSansLao_400Regular",
      color: colors.mutedForeground,
    },
    userEmail: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    metaRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginTop: 12,
    },
    onlinePill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
      backgroundColor: colors.successSoft,
    },
    onlinePillDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.success,
    },
    onlinePillText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.success,
    },
    roleBadge: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      backgroundColor: colors.accent,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.primaryBorder,
    },
    roleBadgeText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.primaryText,
    },
    deptText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    sectionLabel: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.mutedForeground,
      textTransform: "uppercase",
      marginTop: 20,
      marginBottom: 8,
      marginLeft: 4,
    },
    card: {
      backgroundColor: colors.card,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 14,
    },
    divider: { height: 1, backgroundColor: colors.border },
    // Indented to line up with the row titles above it, not the row icons.
    appearanceControl: { marginHorizontal: 16, marginBottom: 14, marginTop: -4 },
    infoRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: 14,
    },
    infoRowTap: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: 14,
      gap: 12,
    },
    infoLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
    },
    infoValueWrap: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      flexShrink: 1,
    },
    infoValue: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
      flexShrink: 1,
    },
    reportRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 14,
    },
    reportIcon: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.accent,
      alignItems: "center",
      justifyContent: "center",
    },
    reportTitle: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    reportSub: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    settingRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 13,
    },
    settingIcon: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: "center",
      justifyContent: "center",
    },
    settingTitle: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    settingSub: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    settingValue: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.mutedForeground,
    },
    soonBadge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 999,
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
    },
    soonText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 10,
      color: colors.mutedForeground,
    },
    signOutBtn: {
      height: 52,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      backgroundColor: colors.card,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.border,
      marginTop: 24,
    },
    signOutText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 15,
      color: colors.destructive,
    },
    editOverlay: {
      flex: 1,
      backgroundColor: colors.overlay,
    },
    editSheet: {
      backgroundColor: colors.card,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      borderTopWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 20,
      paddingTop: 8,
    },
    grabber: {
      alignSelf: "center",
      width: 36,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
      marginBottom: 12,
    },
    sheetTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.foreground,
      marginBottom: 16,
    },
    fieldLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      marginBottom: 6,
    },
    input: {
      height: 48,
      backgroundColor: colors.input,
      borderRadius: colors.radiusInput,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      color: colors.foreground,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      marginBottom: 14,
    },
    editActions: {
      flexDirection: "row",
      gap: 8,
      marginTop: 8,
    },
    cancelBtn: {
      height: 48,
      backgroundColor: colors.secondary,
      borderRadius: colors.radiusInput,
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
      height: 48,
      backgroundColor: colors.primary,
      borderRadius: colors.radiusInput,
      alignItems: "center",
      justifyContent: "center",
    },
    saveBtnText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.primaryForeground,
    },
  });
}
