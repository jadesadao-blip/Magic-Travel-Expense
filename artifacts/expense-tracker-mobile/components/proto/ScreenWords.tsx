import { Feather } from "@expo/vector-icons";
import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { NavBar } from "@/components/proto/native/NavBar";
import { Badge, Card, Text } from "@/components/ui";
import { GLOSSARY, STATUS, type Status } from "@/components/proto/mockData";
import { spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";

const SEVERITY: Record<
  (typeof GLOSSARY)[number]["severity"],
  { label: string; tone: "warning" | "destructive" | "info" | "neutral" }
> = {
  jargon: { label: "ຄຳສະເພາະທາງ", tone: "warning" },
  inconsistent: { label: "ໃຊ້ບໍ່ຄືກັນ", tone: "destructive" },
  translit: { label: "ທັບສັບ", tone: "info" },
  vague: { label: "ຄວາມໝາຍກວ້າງ", tone: "neutral" },
};

const ORDER: readonly Status[] = [
  "DRAFT",
  "ACTIVE",
  "SUBMITTED",
  "APPROVED",
  "REJECTED",
  "CLEARED",
];

/**
 * The wording audit, shown in-app so copy can be reviewed in context rather
 * than in a spreadsheet.
 *
 * Every row is a term the current app ships that a Lao-speaking reviewer
 * flagged as unclear, paired with a proposed replacement and the reason. None
 * of this is applied to the real i18n catalog yet — it is a proposal.
 */
export function ScreenWords({ onBack }: { onBack: () => void }) {
  const colors = useColors();
  const s = styles();

  const inconsistentCount = GLOSSARY.filter((g) => g.severity === "inconsistent").length;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <NavBar title="ຄຳສັບທີ່ສະເໜີປ່ຽນ" onBack={onBack} compact themeToggle={false} />
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <Text variant="footnote" tone="muted">
          ຄຳທີ່ອ່ານແລ້ວບໍ່ເຂົ້າໃຈ ແລະ ຄຳທີ່ສະເໜີໃຫ້ໃຊ້ແທນ
        </Text>

      <Card style={[s.alert, { backgroundColor: colors.destructiveSoft }]} elevation={0}>
        <View style={s.alertRow}>
          <Feather name="alert-triangle" size={16} color={colors.destructiveText} />
          <Text variant="footnote" tone="destructive" style={s.flex}>
            ພົບ {inconsistentCount} ສະຖານະ ທີ່ໃຊ້ຄຳຕ່າງກັນໃນແຕ່ລະໜ້າຈໍ — ອັນນີ້ເຮັດໃຫ້ສັບສົນທີ່ສຸດ
          </Text>
        </View>
      </Card>

      {GLOSSARY.map((g) => {
        const sev = SEVERITY[g.severity];
        return (
          <Card key={g.old} style={s.card}>
            <View style={s.head}>
              <Badge label={sev.label} tone={sev.tone} />
            </View>

            <View style={s.compare}>
              <View style={s.side}>
                <Text variant="micro" tone="muted">
                  ຕອນນີ້
                </Text>
                <Text variant="callout" tone="muted" style={s.strike}>
                  {g.old}
                </Text>
              </View>
              <Feather name="arrow-right" size={16} color={colors.mutedForeground} />
              <View style={s.side}>
                <Text variant="micro" tone="muted">
                  ສະເໜີໃໝ່
                </Text>
                <Text variant="bodyStrong" tone="primary">
                  {g.next}
                </Text>
              </View>
            </View>

            <Text variant="footnote" tone="muted">
              {g.why}
            </Text>
          </Card>
        );
      })}

      <Text variant="title3" style={s.sectionTitle}>
        ສະຖານະທັງໝົດ
      </Text>
      <Text variant="footnote" tone="muted">
        ແຕ່ລະສະຖານະໃຊ້ຊື່ດຽວທົ່ວທັງແອັບ ແລະ ບອກສິ່ງທີ່ຕ້ອງເຮັດຕໍ່
      </Text>

      <Card padded={false} style={s.statusCard}>
        {ORDER.map((key, i) => {
          const st = STATUS[key];
          return (
            <View
              key={key}
              style={[
                s.statusRow,
                i < ORDER.length - 1 && {
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: colors.separator,
                },
              ]}
            >
              <View style={s.statusHead}>
                <Badge label={st.label} tone={st.tone} />
                <Text variant="micro" tone="muted" numeric>
                  {key}
                </Text>
              </View>
              <Text variant="footnote" tone="muted">
                {st.next}
              </Text>
            </View>
          );
        })}
      </Card>

        <Card style={[s.alert, { backgroundColor: colors.infoSoft }]} elevation={0}>
          <Text variant="footnote" style={{ color: colors.infoText }}>
            ຄຳສັບເຫຼົ່ານີ້ຍັງບໍ່ທັນນຳໄປໃຊ້ໃນແອັບຈິງ — ເປັນພຽງຂໍ້ສະເໜີ. ຖ້າເຫັນດີ ຈຶ່ງຄ່ອຍປ່ຽນໃນ i18n catalog.
          </Text>
        </Card>
      </ScrollView>
    </View>
  );
}

// Takes no palette: every color on this screen is applied inline, because the
// tinted alert backgrounds are chosen per-row rather than per-style.
const styles = () =>
  StyleSheet.create({
    content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing["5xl"] },
    flex: { flex: 1, minWidth: 0 },
    alert: { paddingVertical: spacing.md },
    alertRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    card: { gap: spacing.sm },
    head: { flexDirection: "row" },
    compare: { flexDirection: "row", alignItems: "center", gap: spacing.md },
    side: { flex: 1, minWidth: 0, gap: 2 },
    strike: { textDecorationLine: "line-through" },
    sectionTitle: { marginTop: spacing.lg },
    statusCard: { paddingHorizontal: spacing.lg },
    statusRow: { paddingVertical: spacing.md, gap: spacing.xs },
    statusHead: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
  });
