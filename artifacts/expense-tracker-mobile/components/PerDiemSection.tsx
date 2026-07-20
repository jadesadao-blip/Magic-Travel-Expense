import {
  useGetTripPerDiem,
  getGetTripPerDiemQueryKey,
  useGeneratePerDiem,
  usePatchPerDiemRecord,
} from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { showAlert } from "@/utils/alert";
import { formatLocalDate } from "@/utils/date";
import { useColors } from "@/hooks/useColors";
import { useI18n } from "@/i18n";

interface Props {
  tripId: number;
}

function currencySymbol(c: string): string {
  const m: Record<string, string> = {
    LAK: "₭", USD: "$", THB: "฿", EUR: "€", CNY: "¥", VND: "₫",
  };
  return m[c] ?? c;
}

function fmtCur(val: number, currency: string): string {
  const decimals = ["LAK", "VND", "KRW", "JPY"].includes(currency) ? 0 : 2;
  const n = new Intl.NumberFormat("en-US", {
    maximumFractionDigits: decimals,
    minimumFractionDigits: 0,
  }).format(val);
  return currency === "LAK" ? `${n} ₭` : `${currencySymbol(currency)}${n}`;
}

/** Per-diem records store USD magnitude in amountLak for overseas allowances. */
export function recordCurrency(rateSource: string): string {
  return rateSource === "OVERSEAS_ALLOWANCE" ? "USD" : "LAK";
}

/** Sum record amounts grouped by their native currency (LAK vs USD), LAK last. */
export function totalsByCurrency(
  records: { amountLak: number; rateSource: string }[]
): { currency: string; total: number }[] {
  const map = new Map<string, number>();
  for (const r of records) {
    const cur = recordCurrency(r.rateSource);
    map.set(cur, (map.get(cur) ?? 0) + r.amountLak);
  }
  return Array.from(map.entries())
    .map(([currency, total]) => ({ currency, total }))
    .sort((a, b) =>
      a.currency === "LAK" ? 1 : b.currency === "LAK" ? -1 : a.currency.localeCompare(b.currency)
    );
}

export function PerDiemSection({ tripId }: Props) {
  const colors = useColors();
  const perDiem = useI18n().t.perDiem;
  const queryClient = useQueryClient();
  const s = makeStyles(colors);

  const [expandedUsers, setExpandedUsers] = useState<Set<string>>(new Set());
  const [editingRecord, setEditingRecord] = useState<number | null>(null);
  const [editRate, setEditRate] = useState<string>("");

  const { data, isLoading, isError, refetch } = useGetTripPerDiem(tripId, {
    query: { enabled: !!tripId, queryKey: getGetTripPerDiemQueryKey(tripId) },
  });

  const generateMutation = useGeneratePerDiem();
  const patchMutation = usePatchPerDiemRecord();

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: getGetTripPerDiemQueryKey(tripId) });

  const handleGenerate = async () => {
    try {
      const result = await generateMutation.mutateAsync({ tripId });
      showAlert(perDiem.generateSuccessTitle, perDiem.generateSuccessDesc(result.generated));
      await invalidate();
    } catch {
      showAlert(perDiem.errorTitle, perDiem.generateFailDesc);
    }
  };

  const handleToggleHalfDay = async (recordId: number, current: boolean) => {
    try {
      await patchMutation.mutateAsync({ recordId, data: { isHalfDay: !current } });
      await invalidate();
    } catch {
      showAlert(perDiem.errorTitle, perDiem.updateFailDesc);
    }
  };

  const handleSaveRate = async (recordId: number) => {
    const rate = parseFloat(editRate);
    if (isNaN(rate) || rate < 0) {
      showAlert(perDiem.errorTitle, perDiem.rateInvalidDesc);
      return;
    }
    try {
      await patchMutation.mutateAsync({ recordId, data: { rateUsed: rate } });
      setEditingRecord(null);
      await invalidate();
    } catch {
      showAlert(perDiem.errorTitle, perDiem.updateFailDesc);
    }
  };

  const toggleUser = (key: string) => {
    setExpandedUsers((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (isLoading) {
    return (
      <View>
        <Text style={s.sectionTitle}>{perDiem.title}</Text>
        <View style={s.loadingBox}>
          <ActivityIndicator color={colors.primaryText} />
        </View>
      </View>
    );
  }

  if (isError) {
    return (
      <View testID="per-diem-error">
        <Text style={s.sectionTitle}>{perDiem.title}</Text>
        <View style={s.errorBox}>
          <Text style={s.errorTitle}>{perDiem.loadFailTitle}</Text>
          <Text style={s.errorHint}>{perDiem.loadFailHint}</Text>
          <Pressable
            testID="per-diem-retry-button"
            style={({ pressed }) => [s.retryBtn, pressed && { opacity: 0.7 }]}
            onPress={() => refetch()}
          >
            <Text style={s.retryText}>{perDiem.retry}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (!data) return null;

  const hasRecords = data.byUser.length > 0;

  return (
    <View testID="per-diem-section">
      <View style={s.headerRow}>
        <Text style={s.sectionTitle}>{perDiem.title}</Text>
        {data.enabled && (
          <Pressable
            testID="button-generate-per-diem"
            style={({ pressed }) => [s.generateBtn, pressed && { opacity: 0.7 }]}
            onPress={handleGenerate}
            disabled={generateMutation.isPending}
          >
            {generateMutation.isPending ? (
              <ActivityIndicator size="small" color={colors.primaryText} />
            ) : (
              <Feather name="refresh-cw" size={12} color={colors.primaryText} />
            )}
            <Text style={s.generateText}>
              {hasRecords ? perDiem.regenerate : perDiem.generate}
            </Text>
          </Pressable>
        )}
      </View>

      {!data.enabled && (
        <View style={s.mutedBox}>
          <Text style={s.mutedText}>{perDiem.disabled}</Text>
        </View>
      )}

      {data.enabled && !hasRecords && (
        <View style={s.mutedBox}>
          <Text style={s.mutedText}>{perDiem.empty}</Text>
          <Text style={s.mutedHint}>{perDiem.emptyHint}</Text>
        </View>
      )}

      {data.enabled && hasRecords && (
        <>
          <View style={s.totalCard}>
            <View style={s.totalLabelRow}>
              <Feather name="user-check" size={14} color={colors.primaryText} />
              <Text style={s.totalLabel}>{perDiem.totalLabel}</Text>
            </View>
            <View style={s.totalValues} testID="per-diem-total">
              {totalsByCurrency(data.byUser.flatMap((u) => u.records)).map((c) => (
                <Text key={c.currency} style={s.totalValue}>
                  {fmtCur(c.total, c.currency)}
                </Text>
              ))}
            </View>
          </View>

          <View style={s.userList}>
            {data.byUser.map((user) => {
              const userKey = String(user.userId ?? `anon_${user.userName}`);
              const isExpanded = expandedUsers.has(userKey);

              return (
                <View key={userKey} style={s.userCard} testID={`per-diem-user-${userKey}`}>
                  <Pressable
                    testID={`per-diem-user-toggle-${userKey}`}
                    style={({ pressed }) => [s.userRow, pressed && { opacity: 0.8 }]}
                    onPress={() => toggleUser(userKey)}
                  >
                    <View style={s.userNameWrap}>
                      <Feather
                        name={isExpanded ? "chevron-down" : "chevron-right"}
                        size={14}
                        color={colors.mutedForeground}
                      />
                      <Text style={s.userName} numberOfLines={1}>
                        {user.userName}
                      </Text>
                      <Text style={s.dayCount}>{perDiem.dayCount(user.records.length)}</Text>
                    </View>
                    <View style={s.userTotals}>
                      {totalsByCurrency(user.records).map((c) => (
                        <Text key={c.currency} style={s.userTotal}>
                          {fmtCur(c.total, c.currency)}
                        </Text>
                      ))}
                    </View>
                  </Pressable>

                  {isExpanded && (
                    <View style={s.recordsWrap}>
                      <View style={s.recordHeaderRow}>
                        <Text style={[s.recordHeaderText, s.colDate]}>{perDiem.colDate}</Text>
                        <Text style={[s.recordHeaderText, s.colHalf]}>{perDiem.colHalfDay}</Text>
                        <Text style={[s.recordHeaderText, s.colRate]}>{perDiem.colRate}</Text>
                        <Text style={[s.recordHeaderText, s.colAmount]}>{perDiem.colAmount}</Text>
                      </View>
                      {user.records.map((rec) => {
                        const isEditing = editingRecord === rec.id;
                        const isPatchPending =
                          patchMutation.isPending &&
                          patchMutation.variables?.recordId === rec.id;

                        return (
                          <View
                            key={rec.id}
                            style={s.recordRow}
                            testID={`per-diem-record-${rec.id}`}
                          >
                            <Text style={[s.recordDate, s.colDate]}>
                              {formatLocalDate(rec.expenseDate)}
                            </Text>

                            <View style={s.colHalf}>
                              <Pressable
                                testID={`per-diem-halfday-${rec.id}`}
                                style={[s.halfChip, rec.isHalfDay && s.halfChipActive]}
                                onPress={() => handleToggleHalfDay(rec.id, rec.isHalfDay)}
                                disabled={isPatchPending}
                              >
                                {isPatchPending ? (
                                  <ActivityIndicator size="small" color={colors.mutedForeground} />
                                ) : (
                                  <Text
                                    style={[s.halfChipText, rec.isHalfDay && s.halfChipTextActive]}
                                  >
                                    {rec.isHalfDay ? "½" : perDiem.fullDay}
                                  </Text>
                                )}
                              </Pressable>
                            </View>

                            {isEditing ? (
                              <View style={s.rateEditWrap}>
                                <TextInput
                                  testID={`per-diem-rate-input-${rec.id}`}
                                  style={s.rateInput}
                                  value={editRate}
                                  onChangeText={setEditRate}
                                  keyboardType="numeric"
                                  autoFocus
                                  selectionColor={colors.primaryText}
                                />
                                <Pressable
                                  testID={`per-diem-rate-save-${rec.id}`}
                                  onPress={() => handleSaveRate(rec.id)}
                                  disabled={patchMutation.isPending}
                                >
                                  <Text style={s.rateSave}>{perDiem.save}</Text>
                                </Pressable>
                                <Pressable onPress={() => setEditingRecord(null)}>
                                  <Text style={s.rateCancel}>{perDiem.cancel}</Text>
                                </Pressable>
                              </View>
                            ) : (
                              <Pressable
                                testID={`per-diem-rate-${rec.id}`}
                                style={s.colRate}
                                onPress={() => {
                                  setEditingRecord(rec.id);
                                  setEditRate(String(rec.rateUsed));
                                }}
                              >
                                <Text style={s.rateText}>
                                  {fmtCur(rec.rateUsed, recordCurrency(rec.rateSource))}
                                </Text>
                              </Pressable>
                            )}

                            <Text
                              style={[s.amountText, s.colAmount]}
                              testID={`per-diem-amount-${rec.id}`}
                            >
                              {fmtCur(rec.amountLak, recordCurrency(rec.rateSource))}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        </>
      )}
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    sectionTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.foreground,
      marginBottom: 10,
    },
    headerRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    generateBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      marginBottom: 10,
    },
    generateText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.primaryText,
    },
    loadingBox: {
      backgroundColor: colors.card,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 20,
      alignItems: "center",
    },
    errorBox: {
      backgroundColor: colors.destructiveSoft,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.destructive,
      padding: 16,
      alignItems: "center",
    },
    errorTitle: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.destructive,
    },
    errorHint: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 4,
    },
    retryBtn: {
      marginTop: 10,
      paddingHorizontal: 14,
      paddingVertical: 6,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
    },
    retryText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.foreground,
    },
    mutedBox: {
      backgroundColor: colors.secondary,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      alignItems: "center",
    },
    mutedText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      textAlign: "center",
    },
    mutedHint: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
      marginTop: 6,
      textAlign: "center",
    },
    totalCard: {
      backgroundColor: colors.primarySoft,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.primaryBorder,
      padding: 14,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    totalLabelRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    totalLabel: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.foreground,
    },
    totalValues: {
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "flex-end",
      gap: 8,
      flexShrink: 1,
      minWidth: 0,
    },
    totalValue: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.primaryText,
    },
    userList: {
      marginTop: 8,
      gap: 8,
    },
    userCard: {
      backgroundColor: colors.card,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: "hidden",
    },
    userRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      padding: 14,
      gap: 8,
    },
    userNameWrap: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      flex: 1,
      minWidth: 0,
    },
    userName: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.foreground,
      flexShrink: 1,
      minWidth: 0,
    },
    dayCount: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    userTotals: {
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "flex-end",
      gap: 6,
      flexShrink: 0,
    },
    userTotal: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 13,
      color: colors.foreground,
    },
    recordsWrap: {
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    recordHeaderRow: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 14,
      paddingVertical: 6,
      backgroundColor: colors.secondary,
      gap: 8,
    },
    recordHeaderText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 10,
      color: colors.mutedForeground,
      textTransform: "uppercase",
    },
    recordRow: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderTopWidth: 1,
      borderTopColor: colors.separator,
      gap: 8,
    },
    colDate: {
      flex: 1.2,
      minWidth: 0,
    },
    colHalf: {
      width: 52,
      alignItems: "center",
    },
    colRate: {
      flex: 1,
      alignItems: "flex-end",
    },
    colAmount: {
      flex: 1,
      textAlign: "right",
    },
    recordDate: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.foreground,
    },
    halfChip: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.secondary,
      minWidth: 36,
      alignItems: "center",
    },
    halfChipActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primaryBorder,
    },
    halfChipText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    halfChipTextActive: {
      color: colors.primaryText,
    },
    rateEditWrap: {
      flex: 2,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "flex-end",
      gap: 6,
    },
    rateInput: {
      width: 80,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: colors.radius,
      paddingHorizontal: 6,
      paddingVertical: 3,
      fontSize: 12,
      fontFamily: "NotoSansLao_400Regular",
      color: colors.foreground,
      backgroundColor: colors.background,
      textAlign: "right",
    },
    rateSave: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 11,
      color: colors.primaryText,
    },
    rateCancel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    rateText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
      textDecorationLine: "underline",
    },
    amountText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 12,
      color: colors.foreground,
    },
  });
}
