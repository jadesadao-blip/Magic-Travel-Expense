import {
  useCreateExternalExchange,
  useUpdateExternalExchange,
  useDeleteExternalExchange,
  getGetExternalTripQueryKey,
  getListExternalTripsQueryKey,
  ApiError,
} from "@workspace/api-client-react";
import type {
  ExternalExchangeRecord,
  ExternalExchangeRate,
  ExternalCurrencyTotal,
  ExternalCashAmount,
} from "@workspace/api-client-react";
import {
  DEFAULT_RATE_TABLE,
  getCurrencySymbol,
  getDestinationCurrency,
  formatAmountInput,
  parseAmountInput,
} from "@workspace/currency";
import { Feather } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { showAlert, showConfirm } from "@/utils/alert";
import { getCountryCode } from "@/constants/destinations";
import { useColors } from "@/hooks/useColors";
import { useI18n } from "@/i18n";

interface Props {
  tripId: number;
  canEdit: boolean;
  baseCurrency: string;
  destination: string | null | undefined;
  exchanges: ExternalExchangeRecord[];
  effectiveRates: ExternalExchangeRate[];
  cashAmounts: ExternalCashAmount[] | null;
  cashBalances: ExternalCurrencyTotal[];
}

function fmtAmount(n: number): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function fmtRate(rate: number): string {
  if (!(rate > 0) || !Number.isFinite(rate)) return "—";
  return rate >= 100
    ? Math.round(rate).toLocaleString("en-US")
    : rate.toLocaleString("en-US", { maximumFractionDigits: 4 });
}

/**
 * When a 422 means "this exchange is the only rate source for a currency that
 * still has expenses" (code EXCHANGE_RATE_IN_USE), return the affected
 * currencies as a display string; otherwise null.
 */
function rateInUseCurrencies(err: ApiError): string | null {
  const data = err.data as
    | { code?: string; currencies?: string[] }
    | null;
  if (data?.code !== "EXCHANGE_RATE_IN_USE") return null;
  return Array.isArray(data.currencies) && data.currencies.length > 0
    ? data.currencies.join(", ")
    : "?";
}

/**
 * Cash exchange card for external plans (mobile): per-currency cash balances,
 * the list of recorded exchanges, and a minimal add/edit form (from, given,
 * to, received — the rate is always derived, never typed).
 */
export function ExternalExchangeCard({
  tripId,
  canEdit,
  baseCurrency,
  destination,
  exchanges,
  effectiveRates,
  cashAmounts,
  cashBalances,
}: Props) {
  const colors = useColors();
  const t = useI18n().t.external;
  const queryClient = useQueryClient();
  const s = makeStyles(colors);

  const { mutateAsync: createExchange, isPending: isCreating } =
    useCreateExternalExchange();
  const { mutateAsync: updateExchange, isPending: isUpdating } =
    useUpdateExternalExchange();
  const { mutateAsync: deleteExchange } = useDeleteExternalExchange();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExternalExchangeRecord | null>(null);
  const [fromCurrency, setFromCurrency] = useState(baseCurrency || "LAK");
  const [toCurrency, setToCurrency] = useState("LAK");
  const [amountGiven, setAmountGiven] = useState("");
  const [amountReceived, setAmountReceived] = useState("");

  const givenInputRef = useRef<TextInput>(null);

  // Currencies the user can exchange FROM: whatever they actually hold —
  // cash balances first (dominant bucket first), then the base currency and
  // any currency with a usable effective rate.
  const fromOptions = useMemo(() => {
    const opts: string[] = [];
    const push = (c: string) => {
      if (c && !opts.includes(c)) opts.push(c);
    };
    for (const b of [...cashBalances].sort((x, y) => y.amount - x.amount)) {
      if (b.amount > 0) push(b.currency);
    }
    for (const c of cashAmounts ?? []) push(c.currency);
    push(baseCurrency || "LAK");
    push("LAK");
    for (const r of effectiveRates) if (r.rate > 0) push(r.currency);
    return opts;
  }, [cashBalances, cashAmounts, baseCurrency, effectiveRates]);

  // Currencies the user can exchange INTO: destination currency first, then
  // everything already in play, then the built-in table's currencies.
  const destCurrency = useMemo(
    () => getDestinationCurrency(getCountryCode(destination ?? "")),
    [destination],
  );
  const toOptions = useMemo(() => {
    const opts: string[] = [];
    const push = (c: string) => {
      if (c && !opts.includes(c)) opts.push(c);
    };
    push(destCurrency);
    for (const c of fromOptions) push(c);
    for (const c of Object.keys(DEFAULT_RATE_TABLE)) push(c);
    return opts;
  }, [destCurrency, fromOptions]);

  /** Dominant cash currency = largest positive cash balance, else base. */
  function defaultFromCurrency(): string {
    const positive = cashBalances.filter((b) => b.amount > 0);
    if (positive.length > 0) {
      return positive.reduce((a, b) => (b.amount > a.amount ? b : a)).currency;
    }
    if (cashAmounts && cashAmounts.length > 0) {
      return cashAmounts.reduce((a, b) => (b.amount > a.amount ? b : a))
        .currency;
    }
    return baseCurrency || "LAK";
  }

  function openAddForm() {
    const from = defaultFromCurrency();
    const to =
      destCurrency !== from
        ? destCurrency
        : (toOptions.find((c) => c !== from) ?? "LAK");
    setEditing(null);
    setFromCurrency(from);
    setToCurrency(to);
    setAmountGiven("");
    setAmountReceived("");
    setFormOpen(true);
  }

  function openEditForm(x: ExternalExchangeRecord) {
    setEditing(x);
    setFromCurrency(x.fromCurrency);
    setToCurrency(x.toCurrency);
    setAmountGiven(String(x.amountGiven));
    setAmountReceived(String(x.amountReceived));
    setFormOpen(true);
  }

  // Minimal-taps UX: focus the amount field as soon as the form opens.
  useEffect(() => {
    if (!formOpen) return undefined;
    const id = setTimeout(() => givenInputRef.current?.focus(), 80);
    return () => clearTimeout(id);
  }, [formOpen]);

  const given = parseFloat(amountGiven);
  const received = parseFloat(amountReceived);
  const derivedRate =
    given > 0 && received > 0 && fromCurrency !== toCurrency
      ? received / given
      : null;

  async function refresh() {
    await queryClient.invalidateQueries({
      queryKey: getGetExternalTripQueryKey(tripId),
    });
    await queryClient.invalidateQueries({
      queryKey: getListExternalTripsQueryKey(),
    });
  }

  async function handleSave() {
    if (fromCurrency === toCurrency) {
      showAlert(t.exchangeSameCurrency);
      return;
    }
    if (!(given > 0) || !(received > 0)) {
      showAlert(t.exchangeInvalidAmounts);
      return;
    }
    const body = {
      fromCurrency,
      amountGiven: given,
      toCurrency,
      amountReceived: received,
    };
    try {
      if (editing) {
        await updateExchange({ exchangeId: editing.id, data: body });
      } else {
        await createExchange({ tripId, data: body });
      }
      await refresh();
      setFormOpen(false);
      setEditing(null);
    } catch (err) {
      // 422 with EXCHANGE_RATE_IN_USE = the edit would strand expenses in a
      // currency whose only rate source is this exchange; other 422s = the
      // from-currency has no usable LAK rate, so the exchange's kip value
      // (and the derived rate chain) cannot be computed.
      if (err instanceof ApiError && err.status === 422) {
        const strand = rateInUseCurrencies(err);
        showAlert(
          strand
            ? t.exchangeRateInUse(strand)
            : t.exchangeNoRateFrom(fromCurrency),
        );
      } else {
        showAlert(t.exchangeSaveFail);
      }
    }
  }

  function handleDelete(id: number) {
    showConfirm(t.exchangeDeleteConfirm, "", async () => {
      try {
        await deleteExchange({ exchangeId: id });
        await refresh();
      } catch (err) {
        // 422 = deleting would strand expenses recorded in a currency whose
        // only rate source is this exchange.
        const strand =
          err instanceof ApiError && err.status === 422
            ? rateInUseCurrencies(err)
            : null;
        showAlert(strand ? t.exchangeRateInUse(strand) : t.exchangeDeleteFail);
      }
    });
  }

  const busy = isCreating || isUpdating;

  // Nothing to show for read-only viewers of a plan with no exchange activity.
  if (!canEdit && exchanges.length === 0 && cashBalances.length === 0) {
    return null;
  }

  function CurrencyChips({
    options,
    value,
    onPick,
    testIDPrefix,
  }: {
    options: string[];
    value: string;
    onPick: (c: string) => void;
    testIDPrefix: string;
  }) {
    return (
      <View style={s.chipWrap}>
        {[...new Set([...options, value])].map((c) => (
          <Pressable
            key={c}
            style={[s.chip, value === c && s.chipActive]}
            onPress={() => onPick(c)}
            testID={`${testIDPrefix}-${c}`}
          >
            <Text style={[s.chipText, value === c && s.chipTextActive]}>
              {getCurrencySymbol(c)} {c}
            </Text>
          </Pressable>
        ))}
      </View>
    );
  }

  return (
    <View style={s.card} testID="external-exchange-card">
      <View style={s.headerRow}>
        <Text style={s.cardTitle}>{t.exchangeCardTitle}</Text>
        {canEdit && !formOpen && (
          <Pressable
            style={({ pressed }) => [s.addBtn, pressed && { opacity: 0.8 }]}
            onPress={openAddForm}
            testID="external-add-exchange"
          >
            <Feather name="plus" size={14} color={colors.foreground} />
            <Text style={s.addBtnText}>{t.exchangeAddBtn}</Text>
          </Pressable>
        )}
      </View>

      {/* Per-currency cash on hand (brought − exchanged away + received − spent) */}
      {cashBalances.length > 0 && (
        <View style={{ gap: 6 }}>
          <Text style={s.muted}>{t.cashBalancesTitle}</Text>
          <View style={s.chipWrap} testID="external-cash-balances">
            {cashBalances.map((b) => (
              <View
                key={b.currency}
                style={[s.balanceChip, b.amount < 0 && s.balanceChipNegative]}
                testID={`external-balance-${b.currency}`}
              >
                <Text
                  style={[
                    s.balanceChipText,
                    b.amount < 0 && { color: colors.destructive },
                  ]}
                >
                  {getCurrencySymbol(b.currency)} {fmtAmount(b.amount)}{" "}
                  {b.currency}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* Recorded exchanges */}
      {exchanges.length === 0 ? (
        !formOpen && <Text style={s.muted}>{t.exchangeNoExchanges}</Text>
      ) : (
        <View style={{ gap: 2 }}>
          {exchanges.map((x) => (
            <View
              key={x.id}
              style={s.exchangeRow}
              testID={`external-exchange-row-${x.id}`}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={s.exchangeAmountsRow}>
                  <Text style={s.exchangeAmount} numberOfLines={1}>
                    {fmtAmount(x.amountGiven)} {x.fromCurrency}
                  </Text>
                  <Feather
                    name="arrow-right"
                    size={13}
                    color={colors.mutedForeground}
                  />
                  <Text style={s.exchangeAmount} numberOfLines={1}>
                    {fmtAmount(x.amountReceived)} {x.toCurrency}
                  </Text>
                </View>
                <Text style={s.exchangeRate} numberOfLines={1}>
                  {t.exchangeDerivedRate(
                    x.fromCurrency,
                    x.toCurrency,
                    fmtRate(x.rate),
                  )}
                </Text>
              </View>
              {canEdit && (
                <>
                  <Pressable
                    style={s.iconBtn}
                    onPress={() => openEditForm(x)}
                    testID={`external-edit-exchange-${x.id}`}
                  >
                    <Feather
                      name="edit-2"
                      size={14}
                      color={colors.mutedForeground}
                    />
                  </Pressable>
                  <Pressable
                    style={s.iconBtn}
                    onPress={() => handleDelete(x.id)}
                    testID={`external-delete-exchange-${x.id}`}
                  >
                    <Feather
                      name="trash-2"
                      size={14}
                      color={colors.mutedForeground}
                    />
                  </Pressable>
                </>
              )}
            </View>
          ))}
        </View>
      )}

      {/* Minimal add/edit form — from, given, to, received; rate derived */}
      {canEdit && formOpen && (
        <View style={s.form} testID="external-exchange-form">
          <View style={{ gap: 6 }}>
            <Text style={s.label}>{t.exchangeFromLabel}</Text>
            <CurrencyChips
              options={fromOptions}
              value={fromCurrency}
              onPick={setFromCurrency}
              testIDPrefix="external-exchange-from"
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={s.label}>{t.exchangeGivenLabel}</Text>
            <TextInput
              ref={givenInputRef}
              style={s.input}
              value={formatAmountInput(amountGiven)}
              onChangeText={(v) => setAmountGiven(parseAmountInput(v))}
              placeholder="0"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              testID="external-exchange-given"
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={s.label}>{t.exchangeToLabel}</Text>
            <CurrencyChips
              options={toOptions}
              value={toCurrency}
              onPick={setToCurrency}
              testIDPrefix="external-exchange-to"
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={s.label}>{t.exchangeReceivedLabel}</Text>
            <TextInput
              style={s.input}
              value={formatAmountInput(amountReceived)}
              onChangeText={(v) => setAmountReceived(parseAmountInput(v))}
              placeholder="0"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              testID="external-exchange-received"
            />
          </View>

          {derivedRate != null && (
            <Text style={s.derivedRate} testID="external-exchange-derived-rate">
              {t.exchangeDerivedRate(
                fromCurrency,
                toCurrency,
                fmtRate(derivedRate),
              )}
            </Text>
          )}

          <View style={s.formActions}>
            <Pressable
              style={({ pressed }) => [
                s.saveBtn,
                busy && { opacity: 0.5 },
                pressed && { opacity: 0.9 },
              ]}
              onPress={handleSave}
              disabled={busy}
              testID="external-save-exchange"
            >
              <Text style={s.saveBtnText}>{t.save}</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [s.cancelBtn, pressed && { opacity: 0.8 }]}
              onPress={() => {
                setFormOpen(false);
                setEditing(null);
              }}
              testID="external-cancel-exchange"
            >
              <Text style={s.cancelBtnText}>{t.cancel}</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      gap: 12,
    },
    headerRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    cardTitle: {
      fontSize: 14,
      fontWeight: "700",
      color: colors.foreground,
    },
    addBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    addBtnText: {
      fontSize: 12,
      fontWeight: "600",
      color: colors.foreground,
    },
    muted: {
      fontSize: 12,
      color: colors.mutedForeground,
    },
    chipWrap: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
    },
    chip: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    chipActive: {
      borderColor: colors.primaryBorder,
      backgroundColor: colors.primarySoft,
    },
    chipText: {
      fontSize: 12,
      color: colors.foreground,
    },
    chipTextActive: {
      color: colors.primaryText,
      fontWeight: "600",
    },
    balanceChip: {
      backgroundColor: colors.muted,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    balanceChipNegative: {
      backgroundColor: colors.destructiveSoft,
    },
    balanceChipText: {
      fontSize: 12,
      fontWeight: "600",
      color: colors.foreground,
    },
    exchangeRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingVertical: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    exchangeAmountsRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      minWidth: 0,
    },
    exchangeAmount: {
      fontSize: 13,
      fontWeight: "600",
      color: colors.foreground,
      minWidth: 0,
    },
    exchangeRate: {
      fontSize: 11,
      color: colors.mutedForeground,
      minWidth: 0,
    },
    iconBtn: {
      width: 32,
      height: 32,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 8,
    },
    form: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      padding: 12,
      gap: 12,
    },
    label: {
      fontSize: 12,
      fontWeight: "600",
      color: colors.mutedForeground,
    },
    input: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 14,
      color: colors.foreground,
      backgroundColor: colors.background,
    },
    derivedRate: {
      fontSize: 12,
      fontWeight: "500",
      color: colors.mutedForeground,
    },
    formActions: {
      flexDirection: "row",
      gap: 8,
    },
    saveBtn: {
      flex: 1,
      height: 42,
      borderRadius: 12,
      backgroundColor: colors.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    saveBtnText: {
      fontSize: 14,
      fontWeight: "700",
      color: colors.primaryForeground,
    },
    cancelBtn: {
      height: 42,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 16,
    },
    cancelBtnText: {
      fontSize: 13,
      fontWeight: "500",
      color: colors.foreground,
    },
  });
}
