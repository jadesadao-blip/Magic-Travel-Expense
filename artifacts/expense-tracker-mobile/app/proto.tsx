import { Feather } from "@expo/vector-icons";
import { Redirect } from "expo-router";
import React, { useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PhoneFrame, FRAME_INSETS } from "@/components/proto/native/PhoneFrame";
import { PushView } from "@/components/proto/native/PushView";
import { Sheet } from "@/components/proto/native/Sheet";
import { TabBar, type TabItem } from "@/components/proto/native/TabBar";
import { ScreenAdd, type AddResult } from "@/components/proto/ScreenAdd";
import { ScreenDashboard } from "@/components/proto/ScreenDashboard";
import { ScreenNewTrip } from "@/components/proto/ScreenNewTrip";
import { ScreenPolicy } from "@/components/proto/ScreenPolicy";
import { ScreenSettings } from "@/components/proto/ScreenSettings";
import { ScreenTrip } from "@/components/proto/ScreenTrip";
import { ScreenTravel } from "@/components/proto/ScreenTravel";
import { ScreenWords } from "@/components/proto/ScreenWords";
import { useProtoStore } from "@/components/proto/store";
import { type MockTrip } from "@/components/proto/mockData";
import { PROTOTYPE_ENABLED } from "@/constants/prototype";
import { Text } from "@/components/ui";
import { radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";

/**
 * Interactive prototype of the redesigned mobile app.
 *
 * Runs on in-memory fixtures — no Clerk, no API, no database — so structure and
 * wording can be reviewed by using the thing rather than reading a spec.
 *
 * Navigation is local state rather than expo-router: a prototype should not
 * have to negotiate the real app's auth-gated route tree, and modelling the
 * stack explicitly is what lets the push/modal transitions be demonstrated.
 *
 * DEV ONLY.
 */

type Tab = "dashboard" | "travel" | "policy" | "settings";
/** The raised centre button is an action, not a destination. */
type TabSlot = Tab | "add";

export default function ProtoScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const store = useProtoStore();

  const [tab, setTab] = useState<Tab>("dashboard");
  const [openTripId, setOpenTripId] = useState<string | null>(null);
  const [showWords, setShowWords] = useState(false);
  const [addingTo, setAddingTo] = useState<MockTrip | null>(null);
  const [newTrip, setNewTrip] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  if (!PROTOTYPE_ENABLED) return <Redirect href="/" />;

  const s = styles(colors);

  // On desktop web the phone frame supplies the insets; on a device the OS does.
  const isFramed = Platform.OS === "web";
  const topInset = isFramed ? 0 : insets.top;
  const bottomInset = isFramed ? FRAME_INSETS.bottom / 2 : insets.bottom;

  const openTrip = store.trips.find((t) => t.id === openTripId) ?? null;

  const flash = (message: string) => {
    setToast(message);
    setTimeout(() => setToast(null), 1900);
  };

  // Five slots, symmetric around the raised centre action: two destinations,
  // the action, two destinations. Travel and Approval are one screen with a
  // status filter rather than two tabs showing the same records.
  const TABS: readonly TabItem<TabSlot>[] = [
    { key: "dashboard", label: "ພາບລວມ", icon: "grid" },
    { key: "travel", label: "ການເດີນທາງ", icon: "send", badge: store.pendingCount },
    { key: "add", label: "ເພີ່ມລາຍຈ່າຍ", icon: "plus", center: true },
    { key: "policy", label: "ລະບຽບ", icon: "book-open" },
    { key: "settings", label: "ໂປຣໄຟລ໌", icon: "user" },
  ];

  const activeTrip = store.trips.find((t) => t.status === "ACTIVE") ?? store.trips[0];

  const handleTabPress = (key: TabSlot) => {
    if (key === "add") {
      if (activeTrip) setAddingTo(activeTrip);
      return;
    }
    setTab(key);
  };

  const handleSaveExpense = (trip: MockTrip, result: AddResult) => {
    store.addExpense({
      tripId: trip.id,
      title: result.category,
      category: result.category,
      icon: result.icon,
      amountLak: result.amountLak,
      paid: result.paid,
    });
    setAddingTo(null);
    flash("ບັນທຶກລາຍຈ່າຍແລ້ວ");
  };

  return (
    <PhoneFrame>
      <View style={[s.app, { paddingTop: topInset }]} testID="proto-screen">
        <View style={s.body}>
          {tab === "dashboard" && (
            <ScreenDashboard
              trips={store.trips}
              onSeeTrips={() => setTab("travel")}
              onNewTrip={() => setNewTrip(true)}
            />
          )}
          {tab === "travel" && (
            <ScreenTravel
              trips={store.trips}
              onOpen={(t) => setOpenTripId(t.id)}
              onNewTrip={() => setNewTrip(true)}
              onApprove={(id) => {
                store.setStatus(id, "APPROVED");
                flash("ອະນຸມັດແລ້ວ");
              }}
              onReject={(id) => {
                store.setStatus(id, "REJECTED", "ກະລຸນາກວດໃບບິນຄືນ ແລະ ສົ່ງໃໝ່");
                flash("ສົ່ງກັບໄປແກ້ໄຂແລ້ວ");
              }}
            />
          )}
          {tab === "policy" && <ScreenPolicy />}
          {tab === "settings" && <ScreenSettings onOpenWords={() => setShowWords(true)} />}

          {/* Pushed detail screens sit above the tab content and slide in. */}
          <PushView visible={Boolean(openTrip)}>
            {openTrip && (
              <ScreenTrip
                trip={openTrip}
                onBack={() => setOpenTripId(null)}
                onAdd={() => setAddingTo(openTrip)}
              />
            )}
          </PushView>

          <PushView visible={showWords}>
            <ScreenWords onBack={() => setShowWords(false)} />
          </PushView>
        </View>

        {toast && (
          <Animated.View
            entering={FadeIn.duration(160)}
            exiting={FadeOut.duration(200)}
            style={[s.toast, { backgroundColor: colors.foreground, bottom: bottomInset + 78 }]}
          >
            <Feather name="check" size={15} color={colors.background} />
            <Text variant="footnote" style={{ color: colors.background }}>
              {toast}
            </Text>
          </Animated.View>
        )}

        {/* The tab bar hides for pushed screens, matching the platform: a detail
            view owns the full screen and its own primary action. */}
        {!openTrip && !showWords && (
          <TabBar
            tabs={TABS}
            value={tab}
            onChange={handleTabPress}
            bottomInset={bottomInset}
          />
        )}

        <Sheet visible={Boolean(addingTo)} onDismiss={() => setAddingTo(null)}>
          {addingTo && (
            <ScreenAdd
              tripName={addingTo.name}
              onCancel={() => setAddingTo(null)}
              onSave={(result) => handleSaveExpense(addingTo, result)}
            />
          )}
        </Sheet>

        <Sheet visible={newTrip} onDismiss={() => setNewTrip(false)} height={0.8}>
          <ScreenNewTrip
            onCancel={() => setNewTrip(false)}
            onCreate={(input) => {
              const id = store.addTrip(input);
              setNewTrip(false);
              setOpenTripId(id);
              flash("ສ້າງການເດີນທາງແລ້ວ");
            }}
          />
        </Sheet>
      </View>
    </PhoneFrame>
  );
}

const styles = (colors: ReturnType<typeof useColors>) =>
  StyleSheet.create({
    app: { flex: 1, backgroundColor: colors.background },
    body: { flex: 1, overflow: "hidden" },
    toast: {
      position: "absolute",
      alignSelf: "center",
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderRadius: radii.pill,
    },
  });
