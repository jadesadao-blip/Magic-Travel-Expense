import { Feather } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { nightsBetween, type Participant } from "@/components/proto/budgetEngine";
import {
  ACCOMMODATION_CATEGORY,
  ADVANCE_CATEGORY,
  ADVANCE_SUB_CATEGORIES,
  MAX_ATTACHMENTS,
  PER_PERSON_CATEGORIES,
  advanceStatus,
  autoDescription,
  checkAccommodationRates,
  splitEqually,
  validateExpense,
  type FormState,
  type SplitMethod,
} from "@/components/proto/expenseRules";
import { DateSheet } from "@/components/proto/native/DatePicker";
import { CREDIT_CARDS, STAFF } from "@/components/proto/newTripData";
import { formatLao, todayIso } from "@/utils/calendar";
import { kip, type MockExpense } from "@/components/proto/mockData";
import { Badge, Button, Chip, SegmentedControl, Text } from "@/components/ui";
import { HIT_SLOP, radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { errorFeedback, successFeedback, tapFeedback } from "@/utils/haptics";

export interface AddResult {
  amountLak: number;
  category: string;
  icon: MockExpense["icon"];
  paid: MockExpense["paid"];
  description: string;
}

/**
 * Payment methods for a filed expense.
 *
 * Advance cash ("ເງິນແຮ່") is the default and comes first: on a company trip
 * the traveller carries an advance and draws it down, so that is the common
 * case. The corporate card is the alternative. Personal cash is intentionally
 * not offered here — staff are not expected to front their own money.
 */
const PAID: readonly { value: MockExpense["paid"]; label: string }[] = [
  { value: "ເບີກລ່ວງໜ້າ", label: "ເງິນແຮ່ (ເບີກລ່ວງໜ້າ)" },
  { value: "ບັດເຄຣດິດ", label: "ບັດເຄຣດິດ" },
];

const CATEGORIES: readonly { name: string; icon: MockExpense["icon"] }[] = [
  { name: "ຄ່າອາຫານ", icon: "coffee" },
  { name: ACCOMMODATION_CATEGORY, icon: "home" },
  { name: "ຄ່າພາຫະນະ", icon: "truck" },
  { name: "ຄ່າປີ້ຍົນ", icon: "truck" },
  { name: "ຄ່າເອກະສານ", icon: "file-text" },
  { name: ADVANCE_CATEGORY, icon: "gift" },
];

interface Attachment {
  id: string;
  kind: "image" | "pdf";
}

/**
 * Expense entry.
 *
 * The form changes shape by category, because the categories genuinely differ:
 * a hotel bill is split between occupants and checked against entitlements, a
 * flight is attributed to specific travellers, and petty cash draws down an
 * advance. Showing all of those fields at once — which the shipped 1,900-line
 * sheet does — buries the three that matter for the expense at hand.
 *
 * Rules live in `expenseRules.ts` and are unit-tested; this file is the UI.
 */
export function ScreenAdd({
  tripName,
  tripDays = 3,
  advanceLak = 10_000_000,
  advanceUsedLak = 3_400_000,
  onSave,
  onCancel,
}: {
  tripName: string;
  tripDays?: number;
  advanceLak?: number;
  advanceUsedLak?: number;
  onSave: (result: AddResult) => void;
  onCancel: () => void;
}) {
  const colors = useColors();
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState(CATEGORIES[0]);
  // Defaults to advance cash — the money the traveller is already carrying.
  const [paid, setPaid] = useState<MockExpense["paid"]>("ເບີກລ່ວງໜ້າ");
  const [description, setDescription] = useState("");
  const [note, setNote] = useState("");
  const [isNoBill, setIsNoBill] = useState(false);
  const [roomType, setRoomType] = useState<"SINGLE" | "SHARED">("SHARED");
  const [occupantIds, setOccupantIds] = useState<string[]>([]);
  const [travellerIds, setTravellerIds] = useState<string[]>([]);
  const [splitMethod, setSplitMethod] = useState<SplitMethod>("EQUAL");
  const [customShares, setCustomShares] = useState<Record<string, string>>({});
  const [advanceSub, setAdvanceSub] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  // Defaults to today, but any date is allowed — receipts surface late, and
  // locking the field to the trip range just makes people file them wrong.
  const [date, setDate] = useState(todayIso());
  const [pickingDate, setPickingDate] = useState(false);
  const s = styles();

  const value = Number(amount || "0");
  const isAccommodation = category.name === ACCOMMODATION_CATEGORY;
  const isPerPerson = (PER_PERSON_CATEGORIES as readonly string[]).includes(category.name);
  const isAdvance = category.name === ADVANCE_CATEGORY;

  const occupants: Participant[] = useMemo(
    () => STAFF.filter((p) => occupantIds.includes(p.id)),
    [occupantIds],
  );

  const shares = useMemo(() => {
    if (splitMethod === "EQUAL") return splitEqually(value, occupants.length);
    return occupants.map((p) => Number(customShares[p.id] || "0"));
  }, [splitMethod, value, occupants, customShares]);

  const rateWarnings = useMemo(
    () =>
      isAccommodation ? checkAccommodationRates(occupants, shares, nightsBetween(tripDays)) : [],
    [isAccommodation, occupants, shares, tripDays],
  );

  const advance = advanceStatus(advanceLak, advanceUsedLak, isAdvance ? value : 0);

  const formState: FormState = {
    amountLak: value,
    category: category.name,
    description,
    note,
    isNoBill,
    occupantIds,
    travellerIds,
    splitMethod,
    customShares: shares,
    advanceSubCategory: advanceSub,
  };
  const issues = validateExpense(formState);
  const issueFor = (field: keyof FormState) => issues.find((i) => i.field === field)?.message;

  const press = (key: string) => {
    tapFeedback();
    if (key === "del") return setAmount((a) => a.slice(0, -1));
    if (key === "000") return setAmount((a) => (a === "" ? "" : a + "000"));
    setAmount((a) => (a.length >= 12 ? a : a + key));
  };

  /**
   * Simulates the receipt scan. The real flow uploads to storage and asks
   * Gemini for {amount, currency, date, vendor}; here the shape and the
   * latency are reproduced so the interaction can be judged.
   */
  const addAttachment = (kind: Attachment["kind"]) => {
    if (attachments.length >= MAX_ATTACHMENTS) return;
    tapFeedback();
    const first = attachments.length === 0;
    setAttachments((a) => [...a, { id: `${Date.now()}`, kind }]);
    if (first && kind === "image") {
      setScanning(true);
      setTimeout(() => {
        setScanning(false);
        setScanned("ຮ້ານ ນ້ຳຂອງ ເຣສະຕູຣັງ · 14/07/2026");
        setAmount("285000");
        if (description.trim() === "") setDescription("ອາຫານທ່ຽງ");
        successFeedback();
      }, 1400);
    }
  };

  const toggle = (list: string[], set: (v: string[]) => void, id: string) => {
    tapFeedback();
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const autoDesc = isAccommodation
    ? autoDescription(category.name, occupants.map((o) => o.name))
    : isPerPerson
      ? autoDescription(
          category.name,
          STAFF.filter((p) => travellerIds.includes(p.id)).map((p) => p.name),
        )
      : "";

  return (
    <View style={s.sheet}>
      <View style={[s.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={onCancel} hitSlop={HIT_SLOP} accessibilityRole="button">
          <Text variant="callout" tone="primary">
            ຍົກເລີກ
          </Text>
        </Pressable>
        <View style={s.headerCenter}>
          <Text variant="subhead" numberOfLines={1}>
            ເພີ່ມລາຍຈ່າຍ
          </Text>
          <Text variant="micro" tone="muted" numberOfLines={1}>
            {tripName}
          </Text>
        </View>
        <View style={s.headerSide} />
      </View>

      <ScrollView
        contentContainerStyle={s.form}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={s.amountBlock}>
          <Text
            variant="display"
            numeric
            tone={value > 0 ? "default" : "muted"}
            adjustsFontSizeToFit
            numberOfLines={1}
          >
            {value.toLocaleString("en-US")} ₭
          </Text>
          <Text variant="micro" tone="muted">
            ຈຳນວນເງິນ
          </Text>
        </View>

        {/* Receipt capture + AI scan */}
        <Field label="ໃບບິນ" hint={`${attachments.length}/${MAX_ATTACHMENTS}`}>
          <View style={s.wrap}>
            <Pressable
              testID="proto-scan-receipt"
              accessibilityRole="button"
              onPress={() => addAttachment("image")}
              disabled={attachments.length >= MAX_ATTACHMENTS}
              style={[
                s.attachBtn,
                {
                  backgroundColor: colors.primarySoft,
                  borderColor: colors.primaryBorder,
                  opacity: attachments.length >= MAX_ATTACHMENTS ? 0.4 : 1,
                },
              ]}
            >
              <Feather name="camera" size={18} color={colors.primaryText} />
              <Text variant="caption" tone="primary">
                ຖ່າຍຮູບ
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => addAttachment("pdf")}
              disabled={attachments.length >= MAX_ATTACHMENTS}
              style={[
                s.attachBtn,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  opacity: attachments.length >= MAX_ATTACHMENTS ? 0.4 : 1,
                },
              ]}
            >
              <Feather name="paperclip" size={18} color={colors.mutedForeground} />
              <Text variant="caption" tone="muted">
                ແນບໄຟລ໌
              </Text>
            </Pressable>

            {attachments.map((a) => (
              <View key={a.id} style={[s.thumb, { backgroundColor: colors.secondary }]}>
                <Feather
                  name={a.kind === "pdf" ? "file-text" : "image"}
                  size={18}
                  color={colors.mutedForeground}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="ລຶບໄຟລ໌"
                  hitSlop={HIT_SLOP}
                  onPress={() => setAttachments((list) => list.filter((x) => x.id !== a.id))}
                  style={[s.thumbX, { backgroundColor: colors.overlay }]}
                >
                  <Feather name="x" size={10} color="#FFFFFF" />
                </Pressable>
              </View>
            ))}
          </View>

          {scanning && (
            <View style={[s.banner, { backgroundColor: colors.infoSoft }]}>
              <Feather name="loader" size={13} color={colors.infoText} />
              <Text variant="micro" style={{ color: colors.infoText }}>
                ກຳລັງອ່ານໃບບິນ…
              </Text>
            </View>
          )}
          {scanned && !scanning && (
            <View style={[s.banner, { backgroundColor: colors.successSoft }]}>
              <Feather name="check-circle" size={13} color={colors.successText} />
              <Text variant="micro" style={[s.flex, { color: colors.successText }]}>
                ອ່ານໃບບິນສຳເລັດ · {scanned}
              </Text>
            </View>
          )}
        </Field>

        <Field label="ວັນທີ">
          <Pressable
            testID="proto-pick-date"
            accessibilityRole="button"
            onPress={() => {
              tapFeedback();
              setPickingDate(true);
            }}
            style={({ pressed }) => [
              s.dateBtn,
              { backgroundColor: colors.card, borderColor: colors.border },
              pressed && { backgroundColor: colors.accent },
            ]}
          >
            <Feather name="calendar" size={17} color={colors.primaryText} />
            <Text variant="callout" style={s.flex} numberOfLines={1}>
              {formatLao(date)}
            </Text>
            {date === todayIso() && <Badge label="ມື້ນີ້" tone="neutral" />}
            <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
          </Pressable>
        </Field>

        <Field label="ປະເພດລາຍຈ່າຍ">
          <View style={s.wrap}>
            {CATEGORIES.map((c) => (
              <Chip
                key={c.name}
                label={c.name}
                selected={category.name === c.name}
                onPress={() => {
                  setCategory(c);
                  setShowErrors(false);
                }}
              />
            ))}
          </View>
        </Field>

        {/* ── Accommodation: occupants, room type, split ─────────────── */}
        {isAccommodation && (
          <>
            <Field label="ປະເພດຫ້ອງ">
              <SegmentedControl
                value={roomType}
                onChange={setRoomType}
                options={[
                  { value: "SHARED", label: "ຫ້ອງລວມ" },
                  { value: "SINGLE", label: "ຫ້ອງດ່ຽວ" },
                ]}
              />
            </Field>

            <Field
              label="ຜູ້ເຂົ້າພັກ"
              hint={`${occupants.length} ຄົນ`}
              error={showErrors ? issueFor("occupantIds") : undefined}
            >
              <PeoplePicker
                people={STAFF}
                selected={occupantIds}
                onToggle={(id) => toggle(occupantIds, setOccupantIds, id)}
                onAll={() =>
                  setOccupantIds(
                    occupantIds.length === STAFF.length ? [] : STAFF.map((p) => p.id),
                  )
                }
              />
            </Field>

            {occupants.length > 1 && (
              <Field
                label="ແບ່ງຄ່າໃຊ້ຈ່າຍ"
                error={showErrors ? issueFor("customShares") : undefined}
              >
                <SegmentedControl
                  value={splitMethod}
                  onChange={setSplitMethod}
                  options={[
                    { value: "EQUAL", label: "ແບ່ງເທົ່າກັນ" },
                    { value: "CUSTOM", label: "ກຳນົດເອງ" },
                  ]}
                />
                <View style={s.shareList}>
                  {occupants.map((p, i) => (
                    <View key={p.id} style={s.shareRow}>
                      <Text variant="footnote" numberOfLines={1} style={s.flex}>
                        {p.name}
                      </Text>
                      {splitMethod === "EQUAL" ? (
                        <Text variant="footnote" numeric>
                          {kip(shares[i] ?? 0)}
                        </Text>
                      ) : (
                        <TextInput
                          value={customShares[p.id] ?? ""}
                          onChangeText={(v) => setCustomShares((c) => ({ ...c, [p.id]: v }))}
                          keyboardType="numeric"
                          placeholder="0"
                          placeholderTextColor={colors.mutedForeground}
                          selectionColor={colors.primaryText}
                          style={[
                            s.shareInput,
                            {
                              backgroundColor: colors.card,
                              borderColor: colors.border,
                              color: colors.foreground,
                            },
                          ]}
                        />
                      )}
                    </View>
                  ))}
                </View>
              </Field>
            )}

            {rateWarnings.length > 0 && (
              <View style={[s.warnBox, { backgroundColor: colors.warningSoft }]}>
                <View style={s.bannerHead}>
                  <Feather name="alert-triangle" size={14} color={colors.warningText} />
                  <Text variant="caption" style={{ color: colors.warningText }}>
                    ເກີນອັດຕາທີ່ພັກ
                  </Text>
                </View>
                {rateWarnings.map((w) => (
                  <Text key={w.personName} variant="micro" style={{ color: colors.warningText }}>
                    {w.personName}: {kip(w.charged)}/ຄືນ · ສິດ {kip(w.entitled)} · ເກີນ{" "}
                    {kip(w.overBy)}
                  </Text>
                ))}
              </View>
            )}
          </>
        )}

        {/* ── Flight / visa / transport: who travelled ───────────────── */}
        {isPerPerson && (
          <Field
            label="ຜູ້ເດີນທາງ"
            hint={`${travellerIds.length} ຄົນ`}
            error={showErrors ? issueFor("travellerIds") : undefined}
          >
            <PeoplePicker
              people={STAFF}
              selected={travellerIds}
              onToggle={(id) => toggle(travellerIds, setTravellerIds, id)}
              onAll={() =>
                setTravellerIds(
                  travellerIds.length === STAFF.length ? [] : STAFF.map((p) => p.id),
                )
              }
            />
          </Field>
        )}

        {/* ── Advance cash: sub-category + running balance ───────────── */}
        {isAdvance && (
          <>
            <Field label="ໝວດຍ່ອຍ">
              <View style={s.wrap}>
                {ADVANCE_SUB_CATEGORIES.map((sub) => (
                  <Chip
                    key={sub}
                    label={sub}
                    selected={advanceSub === sub}
                    onPress={() => setAdvanceSub(advanceSub === sub ? "" : sub)}
                  />
                ))}
              </View>
              <TextInput
                value={advanceSub}
                onChangeText={setAdvanceSub}
                placeholder="ຫຼື ພິມເອງ…"
                placeholderTextColor={colors.mutedForeground}
                selectionColor={colors.primaryText}
                style={[
                  s.input,
                  { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground },
                ]}
              />
            </Field>

            <View
              style={[
                s.warnBox,
                {
                  backgroundColor: advance.isOverdrawn
                    ? colors.destructiveSoft
                    : colors.secondary,
                },
              ]}
            >
              <View style={s.between}>
                <Text variant="footnote" tone="muted">
                  ເງິນເບີກລ່ວງໜ້າຄົງເຫຼືອ
                </Text>
                <Text variant="footnote" numeric>
                  {kip(advance.remainingBefore)}
                </Text>
              </View>
              <View style={s.between}>
                <Text
                  variant="footnote"
                  tone={advance.isOverdrawn ? "destructive" : "muted"}
                >
                  ຫຼັງບັນທຶກລາຍການນີ້
                </Text>
                <Text
                  variant="bodyStrong"
                  numeric
                  tone={advance.isOverdrawn ? "destructive" : "success"}
                >
                  {kip(advance.remainingAfter)}
                </Text>
              </View>
              {advance.isOverdrawn && (
                <Text variant="micro" tone="destructive">
                  ໃຊ້ເກີນເງິນເບີກລ່ວງໜ້າ {kip(advance.overdraftLak)} — ຕ້ອງເບີກຄືນເພີ່ມ
                </Text>
              )}
            </View>
          </>
        )}

        <Field
          label="ລາຍລະອຽດ"
          hint={autoDesc ? "ສ້າງໃຫ້ອັດຕະໂນມັດ" : undefined}
          error={showErrors ? issueFor("description") : undefined}
        >
          {autoDesc ? (
            <View style={[s.autoBox, { backgroundColor: colors.secondary }]}>
              <Text variant="footnote" tone="muted" numberOfLines={2}>
                {autoDesc}
              </Text>
            </View>
          ) : (
            <TextInput
              testID="proto-description"
              value={description}
              onChangeText={setDescription}
              placeholder="ເຊັ່ນ: ອາຫານທ່ຽງກັບລູກຄ້າ"
              placeholderTextColor={colors.mutedForeground}
              selectionColor={colors.primaryText}
              style={[
                s.input,
                { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground },
              ]}
            />
          )}
        </Field>

        <Field label="ວິທີຈ່າຍ">
          <View style={s.wrap}>
            {PAID.map((p) => (
              <Chip
                key={p.value}
                label={p.label}
                selected={paid === p.value}
                onPress={() => setPaid(p.value)}
              />
            ))}
          </View>
          {paid === "ບັດເຄຣດິດ" ? (
            <View style={[s.cardHint, { backgroundColor: colors.infoSoft }]}>
              <Feather name="credit-card" size={13} color={colors.infoText} />
              <Text variant="micro" style={[s.flex, { color: colors.infoText }]}>
                {CREDIT_CARDS[0].label} · ວົງເງິນເຫຼືອ {kip(CREDIT_CARDS[0].limitLak)}
              </Text>
            </View>
          ) : null}
        </Field>

        {/* No-bill claim: allowed, but only with a stated reason. */}
        <Pressable
          testID="proto-no-bill"
          accessibilityRole="switch"
          accessibilityState={{ checked: isNoBill }}
          onPress={() => {
            tapFeedback();
            setIsNoBill((v) => !v);
          }}
          style={[
            s.noBill,
            {
              backgroundColor: isNoBill ? colors.warningSoft : colors.card,
              borderColor: isNoBill ? colors.warning : colors.border,
            },
          ]}
        >
          <Feather
            name={isNoBill ? "check-square" : "square"}
            size={18}
            color={isNoBill ? colors.warningText : colors.mutedForeground}
          />
          <View style={s.flex}>
            <Text variant="callout">ບໍ່ມີໃບບິນ</Text>
            <Text variant="micro" tone="muted">
              ບັນທຶກໄດ້ ແຕ່ຕ້ອງໃສ່ໝາຍເຫດ
            </Text>
          </View>
        </Pressable>

        <Field
          label="ໝາຍເຫດ"
          hint={isNoBill ? "ບັງຄັບ" : "ບໍ່ບັງຄັບ"}
          error={showErrors ? issueFor("note") : undefined}
        >
          <TextInput
            testID="proto-note"
            value={note}
            onChangeText={setNote}
            placeholder={isNoBill ? "ເປັນຫຍັງຈຶ່ງບໍ່ມີໃບບິນ?" : "…"}
            placeholderTextColor={colors.mutedForeground}
            selectionColor={colors.primaryText}
            multiline
            style={[
              s.input,
              s.noteInput,
              { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground },
            ]}
          />
        </Field>
      </ScrollView>

      <View style={[s.pad, { borderTopColor: colors.border, backgroundColor: colors.surface }]}>
        {showErrors && issues.length > 0 && (
          <View style={[s.banner, { backgroundColor: colors.destructiveSoft }]}>
            <Feather name="alert-circle" size={13} color={colors.destructiveText} />
            <Text variant="micro" tone="destructive" style={s.flex}>
              {issues[0].message}
            </Text>
          </View>
        )}

        <View style={s.keys}>
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "000", "0", "del"].map((k) => (
            <Pressable
              key={k}
              accessibilityRole="button"
              accessibilityLabel={k === "del" ? "ລຶບຕົວເລກ" : k}
              onPress={() => press(k)}
              style={({ pressed }) => [
                s.key,
                { backgroundColor: pressed ? colors.accent : colors.secondary },
              ]}
            >
              {k === "del" ? (
                <Feather name="delete" size={18} color={colors.foreground} />
              ) : (
                <Text variant="title3" numeric>
                  {k}
                </Text>
              )}
            </Pressable>
          ))}
        </View>

        <Button
          label={value > 0 ? `ບັນທຶກ ${kip(value)}` : "ໃສ່ຈຳນວນເງິນກ່ອນ"}
          size="lg"
          fullWidth
          testID="proto-save-expense"
          onPress={() => {
            // The button stays enabled so tapping it can *explain* what is
            // missing. A silently disabled button is how people get stuck.
            if (issues.length > 0) {
              errorFeedback();
              setShowErrors(true);
              return;
            }
            successFeedback();
            onSave({
              amountLak: value,
              category: category.name,
              icon: category.icon,
              paid,
              description: autoDesc || description,
            });
          }}
        />
      </View>

      <DateSheet
        visible={pickingDate}
        value={date}
        hint="ເລືອກວັນທີຂອງລາຍຈ່າຍ"
        onCancel={() => setPickingDate(false)}
        onConfirm={(iso) => {
          setDate(iso);
          setPickingDate(false);
        }}
      />
    </View>
  );
}

function PeoplePicker({
  people,
  selected,
  onToggle,
  onAll,
}: {
  people: readonly Participant[];
  selected: readonly string[];
  onToggle: (id: string) => void;
  onAll: () => void;
}) {
  const colors = useColors();
  const s = styles();
  const allOn = selected.length === people.length;

  return (
    <View style={s.peopleWrap}>
      <Pressable
        accessibilityRole="button"
        onPress={onAll}
        style={[s.allBtn, { borderColor: colors.primaryBorder }]}
      >
        <Feather
          name={allOn ? "check-square" : "square"}
          size={14}
          color={colors.primaryText}
        />
        <Text variant="caption" tone="primary">
          ເລືອກທັງໝົດ
        </Text>
      </Pressable>
      {people.map((p) => {
        const on = selected.includes(p.id);
        return (
          <Pressable
            key={p.id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            onPress={() => onToggle(p.id)}
            style={[
              s.person,
              {
                backgroundColor: on ? colors.primarySoft : colors.card,
                borderColor: on ? colors.primaryBorder : colors.border,
              },
            ]}
          >
            <Feather
              name={on ? "check-square" : "square"}
              size={16}
              color={on ? colors.primaryText : colors.mutedForeground}
            />
            <Text variant="footnote" numberOfLines={1}>
              {p.name}
            </Text>
            <Badge label={`L${p.level}`} tone="neutral" />
          </Pressable>
        );
      })}
    </View>
  );
}

function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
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
      {error ? (
        <Text variant="micro" tone="destructive">
          {error}
        </Text>
      ) : null}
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
    form: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.lg },
    amountBlock: { alignItems: "center", gap: 2 },
    field: { gap: spacing.sm },
    between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
    flex: { flex: 1, minWidth: 0 },
    wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, alignItems: "center" },
    input: {
      minHeight: 46,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: spacing.md,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 16,
    },
    noteInput: { minHeight: 68, paddingTop: spacing.md, textAlignVertical: "top" },
    attachBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.xs + 2,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 2,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth,
    },
    thumb: {
      width: 46,
      height: 46,
      borderRadius: radii.sm,
      alignItems: "center",
      justifyContent: "center",
    },
    thumbX: {
      position: "absolute",
      top: -4,
      right: -4,
      width: 16,
      height: 16,
      borderRadius: 8,
      alignItems: "center",
      justifyContent: "center",
    },
    banner: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.xs + 2,
      padding: spacing.sm,
      borderRadius: radii.sm,
    },
    bannerHead: { flexDirection: "row", alignItems: "center", gap: spacing.xs + 2 },
    warnBox: { padding: spacing.md, borderRadius: radii.md, gap: spacing.xs },
    peopleWrap: { gap: spacing.sm },
    allBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.xs + 2,
      alignSelf: "flex-start",
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs + 2,
      borderRadius: radii.pill,
      borderWidth: StyleSheet.hairlineWidth,
    },
    person: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth,
    },
    shareList: { gap: spacing.sm },
    shareRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    shareInput: {
      width: 120,
      height: 38,
      borderRadius: radii.sm,
      borderWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: spacing.sm,
      fontFamily: "Inter_500Medium",
      fontSize: 14,
      textAlign: "right",
    },
    autoBox: { padding: spacing.md, borderRadius: radii.md },
    cardHint: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.xs + 2,
      padding: spacing.sm,
      borderRadius: radii.sm,
    },
    dateBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth,
    },
    noBill: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth,
    },
    pad: {
      padding: spacing.lg,
      gap: spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    keys: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
    key: {
      width: "31.5%",
      height: 44,
      borderRadius: radii.md,
      alignItems: "center",
      justifyContent: "center",
    },
  });
