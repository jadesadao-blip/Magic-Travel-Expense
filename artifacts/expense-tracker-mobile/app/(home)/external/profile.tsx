import {
  useGetCurrentUser,
  useUpdateCurrentUser,
  useRequestUploadUrl,
  getGetCurrentUserQueryKey,
  customFetch,
} from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useClerk } from "@clerk/expo";
import { showAlert, showConfirm, showMenu } from "@/utils/alert";
import { useColors } from "@/hooks/useColors";
import { useI18n } from "@/i18n";
import UserAvatar from "@/components/UserAvatar";

/**
 * External-user profile editor: change the display name and upload an avatar
 * photo. Mirrors the web ExternalProfileModal and the receipt upload flow
 * (request signed URL → PUT file → finalize POST /me/avatar).
 */
export default function ExternalProfileScreen() {
  const colors = useColors();
  const t = useI18n().t.external;
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const s = makeStyles(colors);

  const { data: user } = useGetCurrentUser();
  const { mutateAsync: updateUser, isPending: saving } = useUpdateCurrentUser();
  const { mutateAsync: requestUpload } = useRequestUploadUrl();
  const { signOut } = useClerk();

  function handleSignOut() {
    showConfirm(t.signOut, t.signOutMessage, () => signOut(), {
      confirmText: t.signOutConfirm,
      cancelText: t.cancel,
      destructive: true,
    });
  }

  const [fullName, setFullName] = useState("");
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);

  useEffect(() => {
    if (user) setFullName(user.fullName ?? "");
  }, [user]);

  function handlePickAvatar() {
    showMenu(t.photoSourceTitle, undefined, [
      { text: t.takePhoto, onPress: () => pickAvatarFrom("camera") },
      { text: t.chooseFromGallery, onPress: () => pickAvatarFrom("gallery") },
      { text: t.cancel, style: "cancel" },
    ]);
  }

  async function pickAvatarFrom(source: "camera" | "gallery") {
    let result: ImagePicker.ImagePickerResult;
    if (source === "camera") {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        showAlert(t.cameraPermissionTitle, t.cameraPermissionMessage);
        return;
      }
      result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.8,
      });
    } else {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showAlert(t.cameraPermissionTitle, t.galleryPermissionMessage);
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
      await qc.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
      showAlert(t.profileSaveSuccess);
    } catch {
      setAvatarPreview(null);
      showAlert(t.uploadFailed);
    } finally {
      setAvatarUploading(false);
    }
  }

  async function handleSave() {
    const name = fullName.trim();
    if (!name) {
      showAlert(t.profileNameRequired);
      return;
    }
    try {
      await updateUser({ data: { fullName: name } });
      await qc.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
      showAlert(t.profileSaveSuccess);
      router.back();
    } catch {
      showAlert(t.profileSaveFail);
    }
  }

  return (
    <View style={[s.container, { paddingTop: insets.top + 12 }]}>
      <View style={s.headerRow}>
        <Pressable
          style={({ pressed }) => [s.iconBtn, pressed && { opacity: 0.7 }]}
          onPress={() => router.back()}
          hitSlop={8}
          testID="external-profile-back"
        >
          <Feather name="arrow-left" size={18} color={colors.foreground} />
        </Pressable>
        <Text style={s.title}>{t.profileTitle}</Text>
      </View>

      <View style={s.body}>
        <View style={s.avatarWrap}>
          <UserAvatar
            userId={user?.id}
            name={fullName || user?.fullName || "?"}
            hasAvatar={!!user?.avatarUrl}
            previewUri={avatarPreview}
            size={96}
          />
          <Pressable
            style={({ pressed }) => [s.cameraBtn, pressed && { opacity: 0.85 }]}
            onPress={handlePickAvatar}
            disabled={avatarUploading}
            testID="external-profile-avatar-upload"
          >
            {avatarUploading ? (
              <ActivityIndicator size="small" color={colors.primaryForeground} />
            ) : (
              <Feather name="camera" size={16} color={colors.primaryForeground} />
            )}
          </Pressable>
        </View>
        <Text style={s.changePhoto}>{t.changePhoto}</Text>

        <View style={s.field}>
          <Text style={s.label}>{t.displayNameLabel}</Text>
          <TextInput
            style={s.input}
            value={fullName}
            onChangeText={setFullName}
            placeholder={t.displayNameLabel}
            placeholderTextColor={colors.mutedForeground}
            testID="external-profile-name-input"
          />
        </View>

        <Pressable
          style={({ pressed }) => [s.saveBtn, pressed && { opacity: 0.9 }]}
          onPress={handleSave}
          disabled={saving}
          testID="external-profile-save"
        >
          {saving ? (
            <ActivityIndicator size="small" color={colors.primaryForeground} />
          ) : (
            <Text style={s.saveBtnText}>{t.save}</Text>
          )}
        </Pressable>

        <Pressable
          style={({ pressed }) => [s.signOutBtn, pressed && { opacity: 0.8 }]}
          onPress={handleSignOut}
          testID="external-profile-sign-out"
        >
          <Feather name="log-out" size={16} color={colors.destructive} />
          <Text style={s.signOutText}>{t.signOut}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    headerRow: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 20,
      paddingBottom: 8,
      gap: 12,
    },
    iconBtn: {
      width: 40,
      height: 40,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    title: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 20,
      color: colors.foreground,
    },
    body: { padding: 20, gap: 16, alignItems: "center" },
    avatarWrap: { marginTop: 8 },
    cameraBtn: {
      position: "absolute",
      bottom: -2,
      right: -2,
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.primary,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 2,
      borderColor: colors.background,
    },
    changePhoto: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
    },
    field: { width: "100%", gap: 6, marginTop: 8 },
    label: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.foreground,
    },
    input: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: colors.radius,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 15,
      color: colors.foreground,
      backgroundColor: colors.card,
    },
    saveBtn: {
      width: "100%",
      backgroundColor: colors.primary,
      borderRadius: colors.radius,
      paddingVertical: 14,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 8,
    },
    saveBtnText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 15,
      color: colors.primaryForeground,
    },
    signOutBtn: {
      width: "100%",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      borderWidth: 1,
      borderColor: colors.destructive,
      borderRadius: colors.radius,
      paddingVertical: 14,
      marginTop: 4,
    },
    signOutText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 15,
      color: colors.destructive,
    },
  });
}
