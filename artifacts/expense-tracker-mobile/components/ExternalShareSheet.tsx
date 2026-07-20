import {
  useListExternalShares,
  useAddExternalShare,
  useUpdateExternalShare,
  useRemoveExternalShare,
  useSearchUsers,
  getSearchUsersQueryKey,
  getListExternalSharesQueryKey,
} from "@workspace/api-client-react";
import type { ExternalShare, SearchedUser } from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { showAlert, showConfirm } from "@/utils/alert";
import { useColors } from "@/hooks/useColors";
import { useI18n } from "@/i18n";

type SharePermission = "EDIT" | "VIEW";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0 || parts[0] === "") return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

interface Props {
  visible: boolean;
  tripId: number;
  onClose: () => void;
}

function PermissionToggle({
  value,
  onChange,
  disabled,
  s,
  colors,
  labels,
}: {
  value: SharePermission;
  onChange: (v: SharePermission) => void;
  disabled?: boolean;
  s: ReturnType<typeof makeStyles>;
  colors: ReturnType<typeof useColors>;
  labels: { view: string; edit: string };
}) {
  return (
    <View style={s.toggle}>
      <Pressable
        disabled={disabled}
        onPress={() => onChange("VIEW")}
        style={[s.toggleBtn, value === "VIEW" && s.toggleBtnActive]}
      >
        <Feather
          name="eye"
          size={11}
          color={value === "VIEW" ? colors.primaryForeground : colors.mutedForeground}
        />
        <Text style={[s.toggleText, value === "VIEW" && s.toggleTextActive]}>
          {labels.view}
        </Text>
      </Pressable>
      <Pressable
        disabled={disabled}
        onPress={() => onChange("EDIT")}
        style={[s.toggleBtn, value === "EDIT" && s.toggleBtnActive]}
      >
        <Feather
          name="edit-2"
          size={11}
          color={value === "EDIT" ? colors.primaryForeground : colors.mutedForeground}
        />
        <Text style={[s.toggleText, value === "EDIT" && s.toggleTextActive]}>
          {labels.edit}
        </Text>
      </Pressable>
    </View>
  );
}

export function ExternalShareSheet({ visible, tripId, onClose }: Props) {
  const colors = useColors();
  const t = useI18n().t.external;
  const insets = useSafeAreaInsets();
  const s = makeStyles(colors);
  const queryClient = useQueryClient();

  const { data: shares, isLoading } = useListExternalShares(tripId, {
    query: {
      queryKey: getListExternalSharesQueryKey(tripId),
      enabled: visible && tripId > 0,
    },
  });

  const [search, setSearch] = useState("");
  const [addPermission, setAddPermission] = useState<SharePermission>("VIEW");
  const { data: results } = useSearchUsers(search.trim(), {
    query: {
      queryKey: getSearchUsersQueryKey(search.trim()),
      enabled: visible && search.trim().length > 0,
    },
  });

  const { mutateAsync: addShare, isPending: adding } = useAddExternalShare();
  const { mutateAsync: updateShare, isPending: updating } =
    useUpdateExternalShare();
  const { mutateAsync: removeShare, isPending: removing } =
    useRemoveExternalShare();

  async function refresh() {
    await queryClient.invalidateQueries({
      queryKey: getListExternalSharesQueryKey(tripId),
    });
  }

  const sharedUserIds = new Set((shares ?? []).map((sh) => sh.userId));
  const labels = { view: t.sharePermView, edit: t.sharePermEdit };

  async function handleAdd(user: SearchedUser) {
    try {
      await addShare({
        tripId,
        data: { userId: user.id, permission: addPermission },
      });
      setSearch("");
      await refresh();
      showAlert(t.shareAdded);
    } catch {
      showAlert(t.shareAddFailed);
    }
  }

  async function handleChange(share: ExternalShare, permission: SharePermission) {
    if (share.permission === permission) return;
    try {
      await updateShare({ tripId, userId: share.userId, data: { permission } });
      await refresh();
    } catch {
      showAlert(t.shareUpdateFailed);
    }
  }

  function handleRemove(share: ExternalShare) {
    showConfirm(
      t.shareRemoveConfirm(share.userName),
      undefined,
      async () => {
        try {
          await removeShare({ tripId, userId: share.userId });
          await refresh();
          showAlert(t.shareRemoved);
        } catch {
          showAlert(t.shareRemoveFailed);
        }
      },
      { destructive: true, confirmText: t.delete, cancelText: t.cancel },
    );
  }

  const filteredResults = (results ?? []).filter(
    (u) => !sharedUserIds.has(u.id),
  );

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={s.overlay} onPress={onClose}>
        <Pressable
          style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={s.header}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.title}>{t.shareTitle}</Text>
              <Text style={s.subtitle}>{t.shareSubtitle}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={8} testID="external-share-close">
              <Feather name="x" size={22} color={colors.mutedForeground} />
            </Pressable>
          </View>

          {/* Search + add */}
          <View style={s.searchRow}>
            <View style={s.searchInputWrap}>
              <Feather name="search" size={15} color={colors.mutedForeground} />
              <TextInput
                style={s.searchInput}
                value={search}
                onChangeText={setSearch}
                placeholder={t.shareSearchPlaceholder}
                placeholderTextColor={colors.mutedForeground}
                testID="external-share-search"
              />
            </View>
            <PermissionToggle
              value={addPermission}
              onChange={setAddPermission}
              s={s}
              colors={colors}
              labels={labels}
            />
          </View>

          <ScrollView showsVerticalScrollIndicator={false}
            style={{ maxHeight: 420 }}
            keyboardShouldPersistTaps="handled"
          >
            {search.trim().length > 0 && (
              <View style={s.resultsBox} testID="external-share-results">
                {filteredResults.length === 0 ? (
                  <Text style={s.emptyText}>{t.shareNoResults}</Text>
                ) : (
                  filteredResults.map((u) => (
                    <Pressable
                      key={u.id}
                      style={s.resultRow}
                      onPress={() => handleAdd(u)}
                      disabled={adding}
                      testID={`external-share-result-${u.id}`}
                    >
                      <View style={s.avatar}>
                        <Text style={s.avatarText}>{initials(u.name)}</Text>
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.rowName} numberOfLines={1}>
                          {u.name}
                        </Text>
                        {(u.email || u.department) && (
                          <Text style={s.rowMeta} numberOfLines={1}>
                            {u.email ?? u.department}
                          </Text>
                        )}
                      </View>
                      <Feather name="plus" size={16} color={colors.primaryText} />
                    </Pressable>
                  ))
                )}
              </View>
            )}

            <Text style={s.sectionLabel}>{t.shareAccessList}</Text>
            {isLoading ? (
              <ActivityIndicator color={colors.primaryText} style={{ marginVertical: 12 }} />
            ) : (
              <View style={{ gap: 8 }} testID="external-share-list">
                {(shares ?? []).map((sh) => (
                  <View
                    key={sh.userId}
                    style={s.shareRow}
                    testID={`external-share-row-${sh.userId}`}
                  >
                    <View style={s.avatar}>
                      <Text style={s.avatarText}>{initials(sh.userName)}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.rowName} numberOfLines={1}>
                        {sh.userName}
                      </Text>
                      {(sh.email || sh.department) && (
                        <Text style={s.rowMeta} numberOfLines={1}>
                          {sh.email ?? sh.department}
                        </Text>
                      )}
                    </View>
                    {sh.isOwner ? (
                      <View style={s.ownerTag}>
                        <Feather name="award" size={13} color={colors.mutedForeground} />
                        <Text style={s.ownerTagText}>{t.shareOwner}</Text>
                      </View>
                    ) : (
                      <>
                        <PermissionToggle
                          value={sh.permission === "EDIT" ? "EDIT" : "VIEW"}
                          onChange={(v) => handleChange(sh, v)}
                          disabled={updating}
                          s={s}
                          colors={colors}
                          labels={labels}
                        />
                        <Pressable
                          onPress={() => handleRemove(sh)}
                          disabled={removing}
                          hitSlop={6}
                          style={s.removeBtn}
                          testID={`external-share-remove-${sh.userId}`}
                        >
                          <Feather name="trash-2" size={15} color={colors.destructive} />
                        </Pressable>
                      </>
                    )}
                  </View>
                ))}
              </View>
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: "flex-end",
    },
    sheet: {
      backgroundColor: colors.background,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      padding: 20,
      gap: 14,
    },
    header: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
    title: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 17,
      color: colors.foreground,
    },
    subtitle: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    searchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    searchInputWrap: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 10,
      height: 42,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
    },
    searchInput: {
      flex: 1,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.foreground,
      padding: 0,
    },
    toggle: {
      flexDirection: "row",
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: "hidden",
    },
    toggleBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 3,
      paddingHorizontal: 9,
      paddingVertical: 8,
      backgroundColor: colors.card,
    },
    toggleBtnActive: { backgroundColor: colors.primary },
    toggleText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    toggleTextActive: { color: colors.primaryForeground },
    resultsBox: {
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: "hidden",
      marginBottom: 12,
    },
    resultRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    emptyText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      textAlign: "center",
      paddingVertical: 12,
    },
    sectionLabel: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.mutedForeground,
      marginBottom: 8,
    },
    shareRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
    },
    avatar: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: colors.muted,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 11,
      color: colors.primaryText,
    },
    rowName: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    rowMeta: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    ownerTag: { flexDirection: "row", alignItems: "center", gap: 4 },
    ownerTagText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    removeBtn: {
      width: 30,
      height: 30,
      alignItems: "center",
      justifyContent: "center",
    },
  });
}
