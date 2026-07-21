import { Feather } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import {
  applyAmounts,
  buildBudget,
  budgetTotals,
  estimateLak,
  hasPresident,
  type DestinationKind,
  type Participant,
} from "@/components/proto/budgetEngine";
import { DateRangeSheet } from "@/components/proto/native/DatePicker";
import {
  addDays,
  daysBetween,
  formatLao,
  nightsInRange,
  todayIso,
  type DateRange,
} from "@/utils/calendar";
import {
  COUNTRIES,
  CURRENCY_CATALOG,
  LAO_PROVINCES,
  PROJECTS,
  STAFF,
  TEMPLATES,
  tripCode,
} from "@/components/proto/newTripData";
import { ParticipantSheet } from "@/components/proto/native/ParticipantSheet";
import {
  PickerField,
  SearchPickerSheet,
  type PickerOption,
} from "@/components/proto/native/SearchPicker";
import { type NewTripInput } from "@/components/proto/store";
import { Badge, Button, Chip, SegmentedControl, Text } from "@/components/ui";
import { HIT_SLOP, radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { successFeedback, tapFeedback } from "@/utils/haptics";

/**
 * Create trip — two steps, per the spec: fill the form, then review the
 * auto-generated budget before saving.
 *
 * The split matters because step 2 is where the policy engine's work becomes
 * visible: per-diem computed per person and level, rooms assigned by seniority
 * and gender, a line per traveller for flights. Saving without seeing that
 * would mean approving numbers nobody checked.
 */
export function ScreenNewTrip({
  onCreate,
  onCancel,
}: {
  onCreate: (input: NewTripInput) => void;
  onCancel: () => void;
}) {
  const colors = useColors();
  const [step, setStep] = useState<1 | 2>(1);

  const [name, setName] = useState("");
  const [project, setProject] = useState(PROJECTS[0]);
  const [kind, setKind] = useState<DestinationKind>("DOMESTIC");
  const [destination, setDestination] = useState<string>(LAO_PROVINCES[0]);
  // Seeded to a 3-day trip starting today so the budget preview has something
  // to show before the user opens the picker.
  const [range, setRange] = useState<DateRange>(() => ({
    start: todayIso(),
    end: addDays(todayIso(), 2),
  }));
  const [pickingDates, setPickingDates] = useState(false);
  const [picked, setPicked] = useState<string[]>([STAFF[0].id]);
  const [guests, setGuests] = useState<Participant[]>([]);
  // Rates are an ordered list, not a fixed record, so currencies can be added
  // and removed. The spec calls for exactly that; three hardcoded fields do not
  // cover a trip that touches a fourth currency.
  const [rates, setRates] = useState<{ code: string; value: string }[]>([
    { code: "USD", value: "22000" },
    { code: "CNY", value: "3050" },
    { code: "VND", value: "0.88" },
  ]);
  const [noBillLimit, setNoBillLimit] = useState("500000");
  const [picking, setPicking] = useState<null | "project" | "destination" | "currency">(null);
  const [pickingPeople, setPickingPeople] = useState(false);
  const s = styles();

  const participants: Participant[] = useMemo(
    () => [...STAFF.filter((p) => picked.includes(p.id)), ...guests],
    [picked, guests],
  );

  // Day count is derived from the range, never stored separately — two sources
  // of truth for trip length is how a budget ends up disagreeing with its dates.
  const days = range.start && range.end ? daysBetween(range.start, range.end) : 0;

  const baseCategories = useMemo(
    () =>
      buildBudget({
        participants,
        kind,
        country: kind === "OVERSEAS" ? destination : undefined,
        days,
      }),
    [participants, kind, destination, days],
  );

  // The traveller's entered amounts, keyed by line id. Seeded from the
  // estimate for pre-filled lines (accommodation) so the field shows a number
  // to adjust rather than a blank the user has to reconstruct from the rate.
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [attachCounts, setAttachCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    // Reseed from scratch whenever the trip's structure changes (who travels,
    // where, how long) — line ids are positional, so keeping old entries would
    // paste a previous room's price onto a different room. Pure re-renders do
    // not change `baseCategories`, so a value the user is typing survives.
    const seed: Record<string, string> = {};
    for (const cat of baseCategories) {
      for (const line of cat.lines) {
        if (line.editable && line.amount > 0) seed[line.id] = String(Math.round(line.amount));
      }
    }
    setAmounts(seed);
    setAttachCounts({});
  }, [baseCategories]);

  // Overlay the entered amounts, so category totals and the sticky footer
  // reflect real ticket prices rather than the estimate.
  const numericAmounts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [id, v] of Object.entries(amounts)) out[id] = Number(v) || 0;
    return out;
  }, [amounts]);

  const categories = useMemo(
    () => applyAmounts(baseCategories, numericAmounts),
    [baseCategories, numericAmounts],
  );

  const totals = budgetTotals(categories);
  const usdRate = Number(rates.find((r) => r.code === "USD")?.value) || 22_000;
  const lakEstimate = estimateLak(totals, usdRate);
  const canContinue = name.trim().length > 0 && participants.length > 0;

  const applyTemplate = (t: (typeof TEMPLATES)[number]) => {
    tapFeedback();
    setName(t.name);
    setKind(t.kind);
    setDestination(t.destination);
    // A template carries a duration, not fixed dates — keep the chosen start
    // and move the end to match the template's length.
    setRange((r) => {
      const start = r.start ?? todayIso();
      return { start, end: addDays(start, t.days - 1) };
    });
  };

  /** Provinces or countries, depending on the destination kind. */
  const destinationOptions: PickerOption[] = useMemo(
    () =>
      kind === "DOMESTIC"
        ? LAO_PROVINCES.map((p) => ({ value: p, label: p, detail: "ພາຍໃນປະເທດ" }))
        : COUNTRIES.map((c) => ({
            value: c.name,
            label: `${c.flag} ${c.name}`,
            detail: `${c.code} · ${c.currency}`,
            keywords: `${c.code} ${c.currency}`,
          })),
    [kind],
  );

  const switchKind = (next: DestinationKind) => {
    setKind(next);
    // The destination list changes with the kind, so the old value would be
    // invalid — reset to the first option of the new list.
    setDestination(next === "DOMESTIC" ? LAO_PROVINCES[0] : COUNTRIES[0].name);
  };

  return (
    <View style={s.sheet}>
      <View style={[s.header, { borderBottomColor: colors.border }]}>
        <Pressable
          onPress={step === 1 ? onCancel : () => setStep(1)}
          hitSlop={HIT_SLOP}
          accessibilityRole="button"
        >
          <Text variant="callout" tone="primary">
            {step === 1 ? "ຍົກເລີກ" : "ກັບຄືນ"}
          </Text>
        </Pressable>
        <View style={s.headerCenter}>
          <Text variant="subhead">ສ້າງແຜນເດີນທາງ</Text>
          <Text variant="micro" tone="muted">
            ຂັ້ນຕອນ {step} ຈາກ 2 · {step === 1 ? "ຕື່ມຂໍ້ມູນ" : "ກວດງົບປະມານ"}
          </Text>
        </View>
        <View style={s.headerSide} />
      </View>

      <View style={[s.progress, { backgroundColor: colors.secondary }]}>
        <View style={[s.progressFill, { backgroundColor: colors.primary, width: step === 1 ? "50%" : "100%" }]} />
      </View>

      <ScrollView
        contentContainerStyle={s.form}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {step === 1 ? (
          <>
            <Field label="ແມ່ແບບ (ບໍ່ບັງຄັບ)">
              <View style={s.wrap}>
                {TEMPLATES.map((t) => (
                  <Chip key={t.id} label={t.name} onPress={() => applyTemplate(t)} />
                ))}
              </View>
            </Field>

            <Field label="ຊື່ແຜນ">
              <TextInput
                testID="proto-trip-name"
                value={name}
                onChangeText={setName}
                placeholder="ເຊັ່ນ: ປະຊຸມລູກຄ້າ"
                placeholderTextColor={colors.mutedForeground}
                selectionColor={colors.primaryText}
                style={[
                  s.input,
                  { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground },
                ]}
              />
            </Field>

            <Field label="ໂຄງການ">
              <PickerField
                testID="proto-pick-project"
                label="ໂຄງການ"
                icon="briefcase"
                value={project.name}
                detail={project.code}
                onPress={() => setPicking("project")}
              />
            </Field>

            <Field label="ປະເພດຈຸດໝາຍ">
              <SegmentedControl
                value={kind}
                onChange={switchKind}
                options={[
                  { value: "DOMESTIC", label: "ພາຍໃນປະເທດ" },
                  { value: "OVERSEAS", label: "ຕ່າງປະເທດ" },
                ]}
              />
            </Field>

            <Field label="ຈຸດໝາຍປາຍທາງ" hint={`ລະຫັດແຜນ: ${tripCode(kind, destination)}`}>
              <PickerField
                testID="proto-pick-destination"
                label="ຈຸດໝາຍປາຍທາງ"
                icon="map-pin"
                value={destination}
                detail={
                  kind === "DOMESTIC"
                    ? "ພາຍໃນປະເທດ"
                    : COUNTRIES.find((c) => c.name === destination)?.currency
                }
                onPress={() => setPicking("destination")}
              />
            </Field>

            <Field
              label="ວັນທີເດີນທາງ"
              hint={`${days} ວັນ · ພັກໂຮງແຮມ ${nightsInRange(range)} ຄືນ`}
            >
              <Pressable
                testID="proto-pick-dates"
                accessibilityRole="button"
                onPress={() => {
                  tapFeedback();
                  setPickingDates(true);
                }}
                style={({ pressed }) => [
                  s.dateBtn,
                  { backgroundColor: colors.card, borderColor: colors.border },
                  pressed && { backgroundColor: colors.accent },
                ]}
              >
                <Feather name="calendar" size={18} color={colors.primaryText} />
                <View style={s.flex}>
                  <Text variant="callout" numberOfLines={1}>
                    {formatLao(range.start!, { withYear: false })} – {formatLao(range.end!)}
                  </Text>
                  <Text variant="micro" tone="muted">
                    ກົດເພື່ອປ່ຽນ
                  </Text>
                </View>
                <Feather name="chevron-right" size={17} color={colors.mutedForeground} />
              </Pressable>
            </Field>

            <Field
              label="ຜູ້ຮ່ວມເດີນທາງ"
              hint={
                hasPresident(participants)
                  ? "ມີປະທານ — ອັດຕາກິນຄິດ 70%"
                  : `${participants.length} ຄົນ`
              }
            >
              <PickerField
                testID="proto-pick-people"
                label="ຜູ້ຮ່ວມເດີນທາງ"
                icon="users"
                value={
                  participants.length === 0
                    ? "ຍັງບໍ່ໄດ້ເລືອກ"
                    : participants.map((p) => p.name).join(", ")
                }
                detail={`${picked.length} ພະນັກງານ · ${guests.length} ແຂກພາຍນອກ`}
                onPress={() => setPickingPeople(true)}
              />
            </Field>

            <Field label="ອັດຕາແລກປ່ຽນ" hint="ຕໍ່ 1 ຫົວໜ່ວຍ = ກີບ">
              {rates.map((r) => (
                <View key={r.code} style={s.rateRow}>
                  <Text variant="callout" style={s.rateCode}>
                    {r.code}
                  </Text>
                  <TextInput
                    testID={`proto-rate-${r.code}`}
                    value={r.value}
                    onChangeText={(v) =>
                      setRates((list) =>
                        list.map((x) => (x.code === r.code ? { ...x, value: v } : x)),
                      )
                    }
                    keyboardType="numeric"
                    selectionColor={colors.primaryText}
                    style={[
                      s.input,
                      s.flex,
                      { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground },
                    ]}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`ລຶບ ${r.code}`}
                    hitSlop={HIT_SLOP}
                    onPress={() => {
                      tapFeedback();
                      setRates((list) => list.filter((x) => x.code !== r.code));
                    }}
                  >
                    <Feather name="x" size={18} color={colors.mutedForeground} />
                  </Pressable>
                </View>
              ))}
              <Pressable
                testID="proto-add-currency"
                accessibilityRole="button"
                onPress={() => {
                  tapFeedback();
                  setPicking("currency");
                }}
                style={[s.addRate, { borderColor: colors.primaryBorder }]}
              >
                <Feather name="plus" size={16} color={colors.primaryText} />
                <Text variant="caption" tone="primary">
                  ເພີ່ມສະກຸນເງິນ
                </Text>
              </Pressable>
            </Field>

            <Field label="ວົງເງິນບໍ່ມີໃບບິນ" hint="ສະເພາະ Admin">
              <TextInput
                value={noBillLimit}
                onChangeText={setNoBillLimit}
                keyboardType="numeric"
                selectionColor={colors.primaryText}
                style={[
                  s.input,
                  { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground },
                ]}
              />
            </Field>
          </>
        ) : (
          <>
            <View style={[s.reviewHead, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text variant="bodyStrong" numberOfLines={1}>
                {name || "ແຜນໃໝ່"}
              </Text>
              <Text variant="footnote" tone="muted">
                {destination} · {formatLao(range.start!, { withYear: false })} –{" "}
                {formatLao(range.end!)}
              </Text>
              <Text variant="footnote" tone="muted">
                {days} ວັນ · ພັກ {nightsInRange(range)} ຄືນ · {participants.length} ຄົນ
              </Text>
              <View style={s.wrap}>
                <Badge label={tripCode(kind, destination)} tone="neutral" />
                <Badge label={project.code} tone="info" />
                {hasPresident(participants) && <Badge label="ເບ້ຍລ້ຽງ 70%" tone="warning" />}
              </View>
            </View>

            {categories.map((cat) => (
              <View
                key={cat.name}
                style={[s.cat, { backgroundColor: colors.card, borderColor: colors.border }]}
              >
                <View style={s.between}>
                  <View style={s.flex}>
                    <Text variant="subhead">{cat.name}</Text>
                    {/* The one category the system fills for you, flagged so it
                        is clear the figure came from policy, not a guess. */}
                    {cat.name.startsWith("ອັດຕາກິນ") ? (
                      <Text variant="micro" tone="success">
                        ດຶງອັດຕະໂນມັດຕາມລະດັບພະນັກງານ
                      </Text>
                    ) : cat.lines.some((l) => l.editable) ? (
                      <Text variant="micro" tone="muted">
                        ໃສ່ຈຳນວນຕົວຈິງ ແລະ ແນບເອກະສານໄດ້
                      </Text>
                    ) : null}
                  </View>
                  <Text variant="subhead" numeric>
                    {cat.totals.USD > 0
                      ? `$${cat.totals.USD.toLocaleString("en-US")}`
                      : `${Math.round(cat.totals.LAK).toLocaleString("en-US")} ₭`}
                  </Text>
                </View>
                {cat.lines.map((line) => (
                  <View key={line.id} style={s.lineBlock}>
                    <View style={s.line}>
                      <View style={s.flex}>
                        <Text variant="footnote" numberOfLines={1}>
                          {line.label}
                        </Text>
                        <Text variant="micro" tone="muted" numberOfLines={1}>
                          {line.detail}
                        </Text>
                      </View>
                      {line.editable ? (
                        <View style={s.amountEntry}>
                          <Text variant="footnote" tone="muted">
                            {line.currency === "USD" ? "$" : "₭"}
                          </Text>
                          <TextInput
                            testID={`proto-amount-${line.id}`}
                            value={amounts[line.id] ?? ""}
                            onChangeText={(v) =>
                              setAmounts((prev) => ({ ...prev, [line.id]: v.replace(/[^0-9]/g, "") }))
                            }
                            keyboardType="numeric"
                            placeholder="0"
                            placeholderTextColor={colors.mutedForeground}
                            selectionColor={colors.primaryText}
                            style={[
                              s.amountInput,
                              {
                                backgroundColor: colors.secondary,
                                borderColor: colors.border,
                                color: colors.foreground,
                              },
                            ]}
                          />
                        </View>
                      ) : (
                        <Text variant="footnote" numeric>
                          {line.currency === "USD"
                            ? `$${line.amount.toLocaleString("en-US")}`
                            : `${Math.round(line.amount).toLocaleString("en-US")} ₭`}
                        </Text>
                      )}
                    </View>

                    {/* Document upload for the categories that need proof:
                        the ticket, the hotel invoice, the visa receipt. */}
                    {line.attachable ? (
                      <Pressable
                        testID={`proto-attach-${line.id}`}
                        accessibilityRole="button"
                        onPress={() => {
                          tapFeedback();
                          setAttachCounts((prev) => ({
                            ...prev,
                            [line.id]: (prev[line.id] ?? 0) + 1,
                          }));
                        }}
                        style={s.attachRow}
                      >
                        <Feather
                          name={attachCounts[line.id] ? "check-circle" : "paperclip"}
                          size={13}
                          color={attachCounts[line.id] ? colors.successText : colors.primaryText}
                        />
                        <Text
                          variant="micro"
                          style={{
                            color: attachCounts[line.id] ? colors.successText : colors.primaryText,
                          }}
                        >
                          {attachCounts[line.id]
                            ? `ແນບເອກະສານແລ້ວ ${attachCounts[line.id]} ໄຟລ໌`
                            : "ແນບໃບບິນ / ໃບເສັດ"}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                ))}
              </View>
            ))}

            <Text variant="micro" tone="muted" style={s.note}>
              ອັດຕາກິນຄິດຕາມນະໂຍບາຍໂດຍອັດຕະໂນມັດ · ຄ່າປີ້ຍົນ ຄ່າທີ່ພັກ ຄ່າວີຊາ ໃສ່ຕົວຈິງ ແລະ ແນບໃບບິນໄດ້
            </Text>
          </>
        )}
      </ScrollView>

      {/* Sticky summary — per-currency subtotals plus one LAK estimate. */}
      <View style={[s.footer, { borderTopColor: colors.border, backgroundColor: colors.surface }]}>
        {step === 2 && (
          <View style={s.totalsRow}>
            <View style={s.flex}>
              <Text variant="micro" tone="muted">
                ງົບປະມານລວມ (ປະມານ)
              </Text>
              <Text variant="title3" numeric>
                {Math.round(lakEstimate).toLocaleString("en-US")} ₭
              </Text>
            </View>
            <View style={s.currencyCol}>
              {totals.LAK > 0 && (
                <Text variant="micro" tone="muted" numeric>
                  {Math.round(totals.LAK).toLocaleString("en-US")} ₭
                </Text>
              )}
              {totals.USD > 0 && (
                <Text variant="micro" tone="muted" numeric>
                  ${totals.USD.toLocaleString("en-US")} × {usdRate.toLocaleString("en-US")}
                </Text>
              )}
            </View>
          </View>
        )}
        <Button
          label={step === 1 ? "ຕໍ່ໄປ · ເບິ່ງງົບປະມານ" : "ບັນທຶກແຜນ"}
          size="lg"
          fullWidth
          disabled={!canContinue}
          testID={step === 1 ? "proto-next-step" : "proto-create-trip"}
          onPress={() => {
            if (step === 1) {
              tapFeedback();
              setStep(2);
              return;
            }
            successFeedback();
            onCreate({
              name: name.trim(),
              place: `${kind === "DOMESTIC" ? "ລາວ" : destination} · ${
                kind === "DOMESTIC" ? destination : ""
              }`.trim(),
              dates: `${formatLao(range.start!, { withYear: false })} – ${formatLao(
                range.end!,
                { withYear: false },
              )}`,
              budgetLak: Math.round(lakEstimate),
              advanceLak: Math.round(lakEstimate * 0.8),
              days,
              people: participants.length,
            });
          }}
        />
      </View>

      <DateRangeSheet
        visible={pickingDates}
        value={range}
        onCancel={() => setPickingDates(false)}
        onConfirm={(next) => {
          setRange(next);
          setPickingDates(false);
        }}
      />

      <SearchPickerSheet
        visible={picking === "project"}
        title="ເລືອກໂຄງການ"
        placeholder="ຄົ້ນຫາລະຫັດ ຫຼື ຊື່ໂຄງການ…"
        value={project.code}
        options={PROJECTS.map((p) => ({ value: p.code, label: p.name, detail: p.code }))}
        onCancel={() => setPicking(null)}
        onSelect={(o) => {
          const next = PROJECTS.find((p) => p.code === o.value);
          if (next) setProject(next);
          setPicking(null);
        }}
      />

      <SearchPickerSheet
        visible={picking === "destination"}
        title={kind === "DOMESTIC" ? "ເລືອກແຂວງ" : "ເລືອກປະເທດ"}
        placeholder={kind === "DOMESTIC" ? "ຄົ້ນຫາແຂວງ…" : "ຄົ້ນຫາປະເທດ…"}
        value={destination}
        options={destinationOptions}
        onCancel={() => setPicking(null)}
        onSelect={(o) => {
          setDestination(o.value);
          setPicking(null);
        }}
      />

      <SearchPickerSheet
        visible={picking === "currency"}
        title="ເພີ່ມສະກຸນເງິນ"
        placeholder="ຄົ້ນຫາລະຫັດ ຫຼື ຊື່ສະກຸນເງິນ…"
        value={null}
        options={CURRENCY_CATALOG.filter((c) => !rates.some((r) => r.code === c.code)).map(
          (c) => ({ value: c.code, label: c.name, detail: `1 ${c.code} ≈ ${c.seedRate.toLocaleString("en-US")} ₭`, prefix: c.code }),
        )}
        onCancel={() => setPicking(null)}
        onSelect={(o) => {
          const seed = CURRENCY_CATALOG.find((c) => c.code === o.value);
          if (seed) setRates((list) => [...list, { code: seed.code, value: String(seed.seedRate) }]);
          setPicking(null);
        }}
      />

      <ParticipantSheet
        visible={pickingPeople}
        staff={STAFF}
        selected={picked}
        guests={guests}
        onCancel={() => setPickingPeople(false)}
        onConfirm={({ staffIds, guests: nextGuests }) => {
          setPicked(staffIds);
          setGuests(nextGuests);
          setPickingPeople(false);
        }}
      />
    </View>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  const s = styles();
  return (
    <View style={s.field}>
      <View style={s.between}>
        <Text variant="caption" tone="muted">
          {label}
        </Text>
        {hint ? (
          <Text variant="micro" tone="muted" numberOfLines={1}>
            {hint}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

const styles = () =>
  StyleSheet.create({
    sheet: { flex: 1 },
    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    headerCenter: { flex: 1, alignItems: "center" },
    headerSide: { width: 56 },
    progress: { height: 3, width: "100%" },
    progressFill: { height: 3 },
    form: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing["3xl"] },
    field: { gap: spacing.sm },
    between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
    flex: { flex: 1, minWidth: 0 },
    wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
    input: {
      height: 46,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: spacing.md,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 16,
    },
    dateBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth,
    },
    people: { gap: spacing.sm },
    person: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth,
    },
    rateRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
    rateCode: { width: 48 },
    addRate: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.xs + 2,
      paddingVertical: spacing.md,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderStyle: "dashed",
    },
    reviewHead: {
      padding: spacing.lg,
      borderRadius: radii.lg,
      borderWidth: StyleSheet.hairlineWidth,
      gap: spacing.sm,
    },
    cat: {
      padding: spacing.lg,
      borderRadius: radii.lg,
      borderWidth: StyleSheet.hairlineWidth,
      gap: spacing.sm,
    },
    lineBlock: { gap: spacing.xs },
    line: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    amountEntry: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
    amountInput: {
      minWidth: 96,
      height: 34,
      borderRadius: radii.sm,
      borderWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: spacing.sm,
      fontFamily: "Inter_500Medium",
      fontSize: 14,
      textAlign: "right",
    },
    attachRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.xs + 1,
      paddingBottom: spacing.xs,
    },
    note: { textAlign: "center" },
    footer: {
      padding: spacing.lg,
      gap: spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    totalsRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
    currencyCol: { alignItems: "flex-end", gap: 1 },
  });
