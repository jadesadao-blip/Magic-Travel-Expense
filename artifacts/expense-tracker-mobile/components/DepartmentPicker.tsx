import { Feather } from "@expo/vector-icons";
import { useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
} from "react-native";
import { useColors } from "@/hooks/useColors";
import { useI18n } from "@/i18n";

/**
 * The list of selectable departments, kept in lockstep with the web
 * onboarding form (`artifacts/expense-tracker/src/pages/onboarding.tsx`).
 * Shared by the Settings profile editor and the onboarding gate.
 */
export const DEPARTMENTS = [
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

export function DepartmentPicker({
  value,
  onChange,
  colors,
}: {
  value: string;
  onChange: (v: string) => void;
  colors: ReturnType<typeof import("@/hooks/useColors").useColors>;
}) {
  const settings = useI18n().t.settings;
  const [open, setOpen] = useState(false);
  const selected = DEPARTMENTS.find((d) => d.value === value);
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
      backgroundColor: "rgba(0,0,0,0.5)",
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
      color: colors.primary,
      fontFamily: "NotoSansLao_700Bold",
    },
  });

  return (
    <>
      <TouchableOpacity style={s.trigger} onPress={() => setOpen(true)} activeOpacity={0.7} testID="department-trigger">
        <Text style={s.triggerText}>
          {selected ? selected.label : settings.selectDepartment}
        </Text>
        <Feather name="chevron-down" size={16} color={colors.mutedForeground} />
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.overlay} onPress={() => setOpen(false)}>
          <Pressable style={s.sheet} onPress={(e) => e.stopPropagation()}>
            <Text style={s.sheetTitle}>{settings.selectDepartment}</Text>
            <ScrollView showsVerticalScrollIndicator={false}>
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
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}
