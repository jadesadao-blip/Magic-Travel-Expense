import {
  useListExchangeLogs,
  getListExchangeLogsQueryKey,
} from "@workspace/api-client-react";
import type { TimelineDay, TripDetail } from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import React, { useMemo } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { formatLocalDate } from "@/utils/date";
import { buildTripLedger, fmtLedgerCurrency as fmtCur } from "@/utils/tripLedger";
import { useColors } from "@/hooks/useColors";
import { useI18n } from "@/i18n";

interface Props {
  trip: TripDetail;
  timeline: TimelineDay[] | undefined;
}

function isAdvanceCashCategory(name: string | null | undefined): boolean {
  if (!name) return false;
  return name === "ເງິນແຮ" || name.startsWith("V.");
}

export function TripLedgerCard({ trip, timeline }: Props) {
  const colors = useColors();
  const ledger = useI18n().t.ledger;
  const s = makeStyles(colors);

  const { data: exchangeData } = useListExchangeLogs(trip.id, {
    query: { queryKey: getListExchangeLogsQueryKey(trip.id), enabled: !!trip.id },
  });
  const exchangeLogs = useMemo(() => exchangeData?.logs ?? [], [exchangeData]);

  const advanceByCurrency = useMemo(() => {
    const m = new Map<string, number>();
    (trip.categories ?? [])
      .filter((c) => isAdvanceCashCategory(c.categoryName))
      .forEach((c) => {
        m.set(c.currency, (m.get(c.currency) ?? 0) + c.allocatedAmount);
      });
    return Array.from(m.entries()).map(([currency, amount]) => ({ currency, amount }));
  }, [trip.categories]);

  const { events, currencies, balances } = useMemo(
    () =>
      buildTripLedger({
        advanceByCurrency,
        exchangeLogs,
        timeline,
        tripStartDate: trip.startDate,
        labels: {
          advanceReceived: ledger.advanceReceived,
          exchangeLabel: ledger.exchangeLabel,
          expenseFallback: ledger.expenseFallback,
        },
      }),
    [advanceByCurrency, exchangeLogs, timeline, trip.startDate, ledger]
  );

  if (events.length === 0 || currencies.length === 0) return null;

  return (
    <View style={s.card} testID="trip-ledger-card">
      <View style={s.headerRow}>
        <Feather name="credit-card" size={14} color={colors.primary} />
        <Text style={s.title}>{ledger.title}</Text>
      </View>

      <View style={s.balancesRow}>
        {currencies.map((c) => {
          const bal = balances[c] ?? 0;
          const negative = bal < -0.0001;
          return (
            <View
              key={c}
              style={[s.balanceChip, negative ? s.balanceChipNeg : s.balanceChipPos]}
              testID={`ledger-balance-${c}`}
            >
              <Text style={s.balanceLabel}>{ledger.balanceRemaining(c)}</Text>
              <Text style={[s.balanceValue, negative ? s.balanceValueNeg : s.balanceValuePos]}>
                {negative ? "-" : ""}
                {fmtCur(bal, c)}
              </Text>
            </View>
          );
        })}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} horizontal showsHorizontalScrollIndicator={false} style={s.tableScroll}>
        <View>
          <View style={s.tableHeadRow}>
            <Text style={[s.headCell, s.colDate]}>{ledger.date}</Text>
            <Text style={[s.headCell, s.colItem]}>{ledger.item}</Text>
            {currencies.map((c) => (
              <View key={c} style={s.curGroup}>
                <Text style={s.curGroupTitle}>{c}</Text>
                <View style={s.curGroupSub}>
                  <Text style={[s.headCellSub, s.colNum]}>{ledger.in}</Text>
                  <Text style={[s.headCellSub, s.colNum]}>{ledger.out}</Text>
                  <Text style={[s.headCellSub, s.colNum]}>{ledger.balance}</Text>
                </View>
              </View>
            ))}
          </View>

          {events.map((e, idx) => {
            const dateStr = (() => {
              try {
                return formatLocalDate(e.date);
              } catch {
                return e.date;
              }
            })();
            return (
              <View key={idx} style={s.tableRow} testID={`ledger-row-${idx}`}>
                <Text style={[s.cellText, s.colDate]}>{dateStr}</Text>
                <View style={[s.colItem, s.itemCell]}>
                  {e.kind !== "exchange" && (
                    <Feather
                      name={e.kind === "expense" ? "arrow-up-right" : "arrow-down-left"}
                      size={11}
                      color={e.kind === "expense" ? colors.destructive : colors.success}
                    />
                  )}
                  <Text style={[s.cellText, s.itemText]} numberOfLines={1}>
                    {e.label}
                  </Text>
                </View>
                {currencies.map((c) => {
                  const delta = e.deltas[c] ?? 0;
                  const inAmt = delta > 0 ? delta : 0;
                  const outAmt = delta < 0 ? -delta : 0;
                  const bal = e.snapshot[c] ?? 0;
                  return (
                    <View key={c} style={s.curGroupSub}>
                      <Text style={[s.cellNum, s.colNum, s.inText]}>
                        {inAmt > 0 ? fmtCur(inAmt, c) : ""}
                      </Text>
                      <Text style={[s.cellNum, s.colNum, s.outText]}>
                        {outAmt > 0 ? fmtCur(outAmt, c) : ""}
                      </Text>
                      <Text style={[s.cellNum, s.colNum, s.balText]}>{fmtCur(bal, c)}</Text>
                    </View>
                  );
                })}
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.card,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: "hidden",
    },
    headerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 14,
      paddingTop: 14,
      paddingBottom: 8,
    },
    title: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
    },
    balancesRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      paddingHorizontal: 14,
      paddingBottom: 12,
    },
    balanceChip: {
      borderRadius: colors.radius,
      borderWidth: 1,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    balanceChipPos: {
      borderColor: colors.success + "40",
      backgroundColor: colors.success + "0D",
    },
    balanceChipNeg: {
      borderColor: colors.destructive + "4D",
      backgroundColor: colors.destructive + "0D",
    },
    balanceLabel: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 9,
      color: colors.mutedForeground,
      textTransform: "uppercase",
    },
    balanceValue: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 13,
    },
    balanceValuePos: {
      color: colors.success,
    },
    balanceValueNeg: {
      color: colors.destructive,
    },
    tableScroll: {
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    tableHeadRow: {
      flexDirection: "row",
      alignItems: "flex-end",
      backgroundColor: colors.secondary,
      paddingVertical: 6,
      paddingHorizontal: 10,
      gap: 8,
    },
    tableRow: {
      flexDirection: "row",
      alignItems: "center",
      borderTopWidth: 1,
      borderTopColor: colors.border + "66",
      paddingVertical: 8,
      paddingHorizontal: 10,
      gap: 8,
    },
    headCell: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 10,
      color: colors.mutedForeground,
    },
    headCellSub: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 9,
      color: colors.mutedForeground,
      textTransform: "uppercase",
      textAlign: "right",
    },
    curGroup: {
      alignItems: "flex-end",
    },
    curGroupTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 10,
      color: colors.mutedForeground,
      marginBottom: 2,
    },
    curGroupSub: {
      flexDirection: "row",
      gap: 6,
    },
    colDate: {
      width: 64,
    },
    colItem: {
      width: 130,
    },
    colNum: {
      width: 72,
    },
    itemCell: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      minWidth: 0,
    },
    itemText: {
      flexShrink: 1,
      minWidth: 0,
    },
    cellText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.foreground,
    },
    cellNum: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 10,
      textAlign: "right",
    },
    inText: {
      color: colors.success,
    },
    outText: {
      color: colors.destructive,
    },
    balText: {
      color: colors.foreground,
      fontFamily: "NotoSansLao_500Medium",
    },
  });
}
