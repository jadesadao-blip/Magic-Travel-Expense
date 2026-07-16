import React, { useState, useEffect, useMemo, useRef } from "react";
import { useLocation } from "wouter";
import { parseISO, differenceInCalendarDays } from "date-fns";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  arrayMove,
} from "@dnd-kit/sortable";
import { restrictToVerticalAxis, restrictToWindowEdges } from "@dnd-kit/modifiers";
import {
  useCreateTrip,
  useUpdateTrip,
  useListMasterCategories,
  useGetCurrentUser,
  getListTripsQueryKey,
  getGetDashboardQueryKey,
  getGetCurrentUserQueryKey,
  getGetTripQueryKey,
  ExchangeRate,
  TripInputStatus,
  type CurrentUser,
  customFetch,
  ApiError,
} from "@workspace/api-client-react";
import {
  BUDGET_CURRENCIES,
  EXCHANGE_RATE_CURRENCIES,
  type BudgetCurrency,
} from "@workspace/api-client-react";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Plus, Trash2, ArrowLeft, MapPin, Globe, LayoutTemplate, CalendarIcon, RefreshCw, AlertTriangle, Loader2 } from "lucide-react";
import BudgetCategoryBlock from "./BudgetCategoryBlock";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import ParticipantSelector from "./ParticipantSelector";
import type { CategoryBlock, SubItem, Participant, EmployeeOption, CategoryAttachment } from "./tripTypes";
import { parseCurrencyInput, formatCurrencyDisplay, formatCurrencyBlur, emptyBlock, emptySubItem } from "./currencyFormat";
import { DESTINATION_LIST, getCountryCodePreview, localizeDestination } from "@/constants/destinations";
import { LAO_PROVINCES } from "@/constants/laoProvinces";
import { DEFAULT_USD_RATE, DEFAULT_CNY_RATE, DEFAULT_VND_RATE, DEFAULT_EXCHANGE_RATES } from "@/constants/exchangeRates";
import { useI18n } from "@/i18n";
import { getOverseasRates } from "./allowanceMatrix";
import {
  PER_DIEM_PRESIDENT_REDUCTION,
  isPresidentLevel,
  isFemaleParticipant,
  appliesPerDiemReduction,
  stripPerDiemNameMarkers,
} from "@workspace/perdiem-rules";

export type OverseasAllowanceRow = { id: number; country: string; level: number; mealRate: number };

function getOverseasMealRateFromDb(
  dbRows: OverseasAllowanceRow[],
  destination: string,
  levelNumber: number,
): number | null {
  const row = dbRows.find(r => r.country === destination && r.level === levelNumber);
  if (row) return Number(row.mealRate);
  // Fallback to hardcoded matrix (covers Russia/UK/UAE and any other missing country)
  const rates = getOverseasRates(destination, levelNumber);
  return rates ? rates.meal : null;
}

const PER_DIEM_CATEGORY = "ອັດຕາກິນຂອງພະນັກງານ";
const ACCOMMODATION_CATEGORY = "ຄ່າທີ່ພັກ";
const FLIGHT_TICKET_CATEGORY = "ຄ່າປີ້ຍົນໄປ-ກັບ";
const VISA_CATEGORY = "ຄ່າວີຊາ";

const PERSON_MATCH_KEYWORDS = [
  "ຄ່າປີ້ຍົນ", "ຄ່າປີ້", "flight", "ticket",
  "ຄ່າວີຊາ", "visa",
  "ອັດຕາກິນ", "per diem", "perdiem", "meal allowance",
];

// Bug 4: hardcoded suggestions for ເງິນແຮ / ສະສາງ categories
const NGIN_HAE_KEYWORDS = ["ເງິນແຮ", "ສະສາງ"];
const NGIN_HAE_SUGGESTIONS = [
  "ຄ່າອາຫານ", "ຄ່າເດີນທາງ", "ຄ່າຮັບຮອງ (VIP)", "ຄ່າລົງທະບຽນ", "ຄ່າທິບ", "ຄ່າອື່ນໆ",
];

function isPersonAutoCategory(name: string): boolean {
  if (name === ACCOMMODATION_CATEGORY) return false;
  const lower = name.toLowerCase();
  return (
    name === PER_DIEM_CATEGORY ||
    name === FLIGHT_TICKET_CATEGORY ||
    name === VISA_CATEGORY ||
    PERSON_MATCH_KEYWORDS.some((k) => lower.includes(k.toLowerCase()))
  );
}

export function computeTripDays(startDate: string, endDate: string): number {
  try {
    const s = parseISO(startDate.includes("T") ? startDate : startDate + "T00:00:00");
    const e = parseISO(endDate.includes("T") ? endDate : endDate + "T00:00:00");
    // Inclusive of both start and end dates (07/06 → 09/06 = 3 days, not 2).
    return Math.max(1, differenceInCalendarDays(e, s) + 1);
  } catch {
    return 1;
  }
}

// Hotel nights = number of overnight stays (07/06 → 09/06 = 2 nights), which is
// one less than the inclusive day count. Used for accommodation cost only.
export function computeTripNights(startDate: string, endDate: string): number {
  try {
    const s = parseISO(startDate.includes("T") ? startDate : startDate + "T00:00:00");
    const e = parseISO(endDate.includes("T") ? endDate : endDate + "T00:00:00");
    return Math.max(1, differenceInCalendarDays(e, s));
  } catch {
    return 1;
  }
}

export function getAutoSubItems(
  categoryName: string,
  participants: Participant[],
  tripDays: number,
  destType: DestinationType,
  destination: string,
  overseasDbRows: OverseasAllowanceRow[],
  existingSubItems?: SubItem[],
): SubItem[] {
  if (participants.length === 0) return [];
  const isPerDiem = categoryName === PER_DIEM_CATEGORY;
  const isFlightOrVisa =
    categoryName === FLIGHT_TICKET_CATEGORY ||
    categoryName === VISA_CATEGORY;

  if (!isPerDiem && !isFlightOrVisa) return [];

  const isOverseas = destType === "international";
  const defaultCurrency = isOverseas ? "USD" as const : "LAK" as const;

  if (isFlightOrVisa) {
    return participants.map((p) => {
      const stableId = `${p.id}-auto`;
      // Match by stableId first (normal recalc); fall back to participant name
      // so manually-entered amounts survive edit-mode, where loaded sub-items
      // carry a fresh UUID instead of the `${p.id}-auto` id.
      const existing =
        existingSubItems?.find((s) => s.id === stableId) ??
        existingSubItems?.find((s) => s.description === (p.userName || "—"));
      return {
        id: stableId,
        description: p.userName || "—",
        rawAmount: existing?.rawAmount ?? "",
        currency: defaultCurrency,
        autoCalc: false,
        managerException: false,
        autoPopulated: true,
      };
    });
  }

  // Per-diem: check President 70% rule
  const hasPresident = participants.some(p => isPresidentLevel(p.levelNumber));

  return participants.flatMap((p): SubItem[] => {
    const stableId = `${p.id}-auto`;
    // Match by stableId first (normal recalc); fall back to participant name so
    // manually-entered amounts (external guests without a rate) survive
    // edit-mode, where loaded sub-items carry a fresh UUID.
    const existing =
      existingSubItems?.find((s) => s.id === stableId) ??
      existingSubItems?.find((s) => s.description === (p.userName || "—"));
    const isExternal = p.isExternalGuest === true || p.userId === null;

    // External / consultant participants carry their own level-equivalent
    // per-diem rate (no employee record). When a level-equivalent rate is set,
    // auto-calc rate × days like an employee (but never the 70% president rule).
    // Without a chosen level / rate they stay manually editable.
    if (isExternal) {
      let guestRate = p.perDiemRate;
      if (isOverseas) {
        // Overseas guests must use the country/level overseas meal rate (USD),
        // never the domestic LAK rate — a LAK number under the USD label inflates
        // the amount ~thousands×. Without a level or a matching overseas rate,
        // keep the row editable and preserve any previously-entered amount.
        const dbMeal =
          p.levelNumber != null
            ? getOverseasMealRateFromDb(overseasDbRows, destination, p.levelNumber)
            : null;
        if (dbMeal === null) {
          return [{
            id: stableId,
            description: p.userName || "—",
            rawAmount: existing?.rawAmount ?? "",
            currency: existing?.currency ?? defaultCurrency,
            autoCalc: false,
            managerException: false,
          }];
        }
        guestRate = dbMeal;
      }
      if (p.levelNumber != null && guestRate > 0) {
        return [{
          id: stableId,
          description: p.userName || "—",
          rawAmount: formatCurrencyDisplay(tripDays * guestRate),
          currency: defaultCurrency,
          autoCalc: true,
          managerException: false,
        }];
      }
      return [{
        id: stableId,
        description: p.userName || "—",
        rawAmount: existing?.rawAmount ?? "",
        currency: existing?.currency ?? defaultCurrency,
        autoCalc: false,
        managerException: false,
      }];
    }

    const isPresident = isPresidentLevel(p.levelNumber);
    // Stored gender is authoritative: explicit MALE is never reclassified as
    // female by the courtesy-title heuristic. The Ms/Mrs/Miss prefix fallback
    // only applies when the gender field is unset (UNSPECIFIED/null).
    const isFemale = isFemaleParticipant(p.gender, p.userName);

    let dailyRate: number;
    if (isOverseas) {
      const dbMeal = getOverseasMealRateFromDb(overseasDbRows, destination, p.levelNumber ?? 0);
      // No overseas meal rate for this country/level (allowances not yet loaded,
      // an unsupported country, or a participant with no level). Do NOT fall back
      // to the domestic LAK rate — it would be shown under the USD label and
      // inflate the amount ~thousands× (e.g. 800,000 LAK → "800,000 USD"). Keep
      // the row editable with any previously-entered amount preserved instead.
      if (dbMeal === null) {
        return [{
          id: stableId,
          description: p.userName || "—",
          rawAmount: existing?.rawAmount ?? "",
          currency: existing?.currency ?? defaultCurrency,
          autoCalc: false,
          managerException: false,
        }];
      }
      dailyRate = dbMeal;
    } else {
      dailyRate = p.perDiemRate;
    }

    // A removed/absent level meal rate (0) must NOT create a 0-value per-diem
    // line — that would falsely flag the trip as over-budget. Skip it instead.
    if (dailyRate <= 0) return [];

    // Overseas: when an L8 president is present, ALL female participants get 70%
    // (including a female president herself), per the business rule.
    // Domestic: all non-presidents get 70%. The decision lives in the shared
    // @workspace/perdiem-rules helper so the server actual generator and this
    // budget allocation can never drift apart (false "over budget" warnings).
    const applyReduction = appliesPerDiemReduction({
      tripType: isOverseas ? "overseas" : "domestic",
      tripHasPresident: hasPresident,
      isPresident,
      isFemale,
    });

    if (applyReduction) {
      dailyRate = dailyRate * PER_DIEM_PRESIDENT_REDUCTION;
    }

    const amount = tripDays * dailyRate;
    const femaleLabel = isOverseas && applyReduction ? " · 70%" : "";
    const desc = `${p.userName || "—"}${femaleLabel}`;

    return [{
      id: stableId,
      description: desc,
      rawAmount: formatCurrencyDisplay(amount),
      currency: defaultCurrency,
      autoCalc: true,
      managerException: false,
      reducedByPresident: applyReduction || undefined,
    }];
  });
}

export function computeRoomSubItemAmount(
  room: SubItem,
  participants: Participant[],
  tripDays: number,
  destType: DestinationType,
): { rawAmount: string; currency: "LAK" | "USD" } {
  const isOverseas = destType === "international";
  const currency = isOverseas ? "USD" as const : "LAK" as const;

  // Overseas accommodation is a MANUAL trip total: hotel costs abroad vary, so
  // the planner types the full per-room total themselves (in USD). Never
  // auto-fill or overwrite it from a nightly rate — just preserve what's there.
  if (isOverseas) return { rawAmount: room.rawAmount || "", currency };

  const occupants = (room.roomOccupantIds ?? [])
    .filter(id => id !== "")
    .map(id => participants.find(p => p.id === id))
    .filter((p): p is Participant => p !== undefined);

  if (occupants.length === 0) return { rawAmount: room.rawAmount || "", currency };

  // Rate auto-fills from the HIGHEST-level occupant's room_rate
  // (employee_levels.accommodationRate). The same rate value is used for both
  // domestic (LAK) and overseas (USD) — only the currency differs. When no
  // rate is available the manual amount is preserved.
  const maxRate = Math.max(0, ...occupants.map(p => p.accommodationRate));

  if (maxRate <= 0) return { rawAmount: room.rawAmount || "", currency };
  return { rawAmount: formatCurrencyDisplay(tripDays * maxRate), currency };
}

/**
 * Auto-assign accommodation rooms from the trip participants.
 *  RULE 1 — L7 & L8 → PRIVATE room (single), one person per room.
 *  RULE 2 — L1-L6 (and anyone with an unknown level) → SHARED room (shared),
 *           grouped by gender, max 2 per room. An odd person out gets a room
 *           to themselves but is still marked SHARED (ລວມ).
 * Room amount auto-fills from the highest-level occupant's rate.
 * Room ids are derived deterministically from the occupants so repeated runs
 * of the recompute effect stay stable (no churn / render loop).
 */
export function autoAssignRooms(
  participants: Participant[],
  tripDays: number,
  destType: DestinationType,
): SubItem[] {
  const valid = participants.filter(p => p.userName.length > 0);
  if (valid.length === 0) return [];

  const makeRoom = (roomType: "single" | "shared", ids: string[]): SubItem => {
    const { rawAmount, currency } = computeRoomSubItemAmount(
      { id: "", description: "", rawAmount: "", currency: "LAK", roomType, roomOccupantIds: ids },
      participants, tripDays, destType,
    );
    return {
      id: `room-${roomType}-${ids.join("-")}`,
      description: "",
      rawAmount,
      currency,
      roomType,
      roomOccupantIds: ids,
    };
  };

  const rooms: SubItem[] = [];

  // RULE 1: L7 & L8 each get their own private room.
  for (const p of valid.filter(p => (p.levelNumber ?? 0) >= 7)) {
    rooms.push(makeRoom("single", [p.id]));
  }

  // RULE 2: L1-L6 (and unknown level) share, grouped by gender, 2 per room.
  // Females are grouped via the shared heuristic (explicit FEMALE gender, or a
  // Ms/Mrs/Miss courtesy title when the gender field is unset) so two women are
  // auto-paired into one shared room even when their gender was never recorded.
  // An explicit MALE is never treated as female; anyone left (gender unset with
  // a non-courtesy name) only shares with their own bucket.
  const sharedPeople = valid.filter(p => (p.levelNumber ?? 0) < 7);
  const females = sharedPeople.filter(p => isFemaleParticipant(p.gender, p.userName));
  const males = sharedPeople.filter(p => p.gender === "MALE");
  const unspecified = sharedPeople.filter(
    p => !isFemaleParticipant(p.gender, p.userName) && p.gender !== "MALE",
  );
  for (const group of [males, females, unspecified]) {
    for (let i = 0; i < group.length; i += 2) {
      const ids = group.slice(i, i + 2).map(p => p.id);
      rooms.push(makeRoom("shared", ids));
    }
  }

  return rooms;
}

const TRIP_PREFILL_KEY = "trip_prefill";

/** Formats a loggedAt date string (date-only or ISO) as "DD/MM" for compact display. */
function formatRateDate(isoStr: string): string {
  const dateOnly = isoStr.includes("T") ? isoStr.split("T")[0] : isoStr;
  const parts = dateOnly.split("-");
  if (parts.length < 3) return dateOnly;
  return `${parseInt(parts[2], 10)}/${parts[1]}`;
}

// Surface the server's own error message (e.g. a validation detail) after the
// generic fallback copy, so a failed save tells the user WHY instead of only
// "could not create/update the trip".
function apiFailDesc(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    const serverMsg = (err.data as { error?: string } | null)?.error;
    if (serverMsg && typeof serverMsg === "string") {
      return `${fallback} (${serverMsg.slice(0, 200)})`;
    }
    return `${fallback} (HTTP ${err.status})`;
  }
  return fallback;
}

const FALLBACK_RATES: ExchangeRate[] = [
  { currency: "USD", rate: DEFAULT_USD_RATE },
  { currency: "CNY", rate: DEFAULT_CNY_RATE },
  { currency: "VND", rate: DEFAULT_VND_RATE },
];

// Ensure the USD row always carries a usable rate (defaulting to 22,000) so the
// new-trip form is never blank, even when a saved rate set exists but its USD
// entry is missing or blank/zero.
function ensureUsdDefault(rates: ExchangeRate[]): ExchangeRate[] {
  const usdIdx = rates.findIndex((r) => r.currency === "USD");
  if (usdIdx === -1) {
    return [{ currency: "USD", rate: DEFAULT_USD_RATE }, ...rates];
  }
  if (!(rates[usdIdx].rate > 0)) {
    const next = [...rates];
    next[usdIdx] = { ...next[usdIdx], rate: DEFAULT_USD_RATE };
    return next;
  }
  return rates;
}

function initialExchangeRates(cachedUser: unknown): ExchangeRate[] {
  const saved = (cachedUser as Record<string, unknown> | undefined)?.defaultExchangeRates;
  if (Array.isArray(saved) && saved.length > 0) {
    return ensureUsdDefault(saved as ExchangeRate[]);
  }
  return FALLBACK_RATES;
}

const INTERNATIONAL_DESTINATIONS = DESTINATION_LIST.map((d) => d.label);

export type DestinationType = "domestic" | "international";

export default function TripNew() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t, lang } = useI18n();

  const cachedUser = queryClient.getQueryData<CurrentUser>(getGetCurrentUserQueryKey());

  const { data: masterCats, isLoading: catsLoading } = useListMasterCategories();
  const categoryNames = useMemo(() => masterCats?.map((c) => c.name) ?? [], [masterCats]);

  const createMutation = useCreateTrip({
    mutation: {
      onSuccess: (data) => {
        queryClient.invalidateQueries({ queryKey: getListTripsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
        sessionStorage.removeItem(TRIP_PREFILL_KEY);
        toast({ title: t.tripNew.createSuccessTitle, description: t.tripNew.createSuccessDesc });
        setLocation(`/trips/${data.id}`);
      },
      onError: (err) => {
        toast({ variant: "destructive", title: t.common.errorTitle, description: apiFailDesc(err, t.tripNew.createFailDesc) });
      },
    },
  });

  const updateMutation = useUpdateTrip({
    mutation: {
      onSuccess: (data) => {
        queryClient.invalidateQueries({ queryKey: getListTripsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
        if (editTripId) queryClient.invalidateQueries({ queryKey: getGetTripQueryKey(editTripId) });
        sessionStorage.removeItem(TRIP_PREFILL_KEY);
        toast({ title: t.tripNew.updateSuccessTitle, description: t.tripNew.updateSuccessDesc });
        setLocation(`/trips/${data.id}`);
      },
      onError: (err) => {
        toast({ variant: "destructive", title: t.common.errorTitle, description: apiFailDesc(err, t.tripNew.updateFailDesc) });
      },
    },
  });

  const [tripName, setTripName] = useState("");
  const [destType, setDestType] = useState<DestinationType>("domestic");
  const [selectedDest, setSelectedDest] = useState("");
  const [startDate, setStartDate] = useState(new Date().toISOString().split("T")[0]);
  const [endDate, setEndDate] = useState(new Date().toISOString().split("T")[0]);
  const [baseCurrency, setBaseCurrency] = useState("LAK");
  const [blocks, setBlocks] = useState<CategoryBlock[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [noBillLimitLak, setNoBillLimitLak] = useState<string>("");

  const { data: currentUser } = useGetCurrentUser();
  const isAdmin = currentUser?.role === "ADMIN";
  const isSuperAdmin = currentUser?.role === "SUPER_ADMIN";
  const canSetNoBillLimit = isAdmin || isSuperAdmin;

  const { data: templates = [] } = useQuery<{ id: string; name: string; baseCurrency: string; categories: { categoryName: string; allocatedAmount: number }[] }[]>({
    queryKey: ["/api/trip-templates"],
    queryFn: async () => {
      try {
        return await customFetch<{ id: string; name: string; baseCurrency: string; categories: { categoryName: string; allocatedAmount: number }[] }[]>("/api/trip-templates");
      } catch {
        return [];
      }
    },
    enabled: !!currentUser,
    staleTime: 60_000,
  });

  function applyTemplate(templateId: string) {
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl) return;
    setBaseCurrency(tpl.baseCurrency);
    const grouped = new Map<string, { categoryName: string; allocatedAmount: number }[]>();
    for (const c of tpl.categories) {
      if (!grouped.has(c.categoryName)) grouped.set(c.categoryName, []);
      grouped.get(c.categoryName)!.push(c);
    }
    const newBlocks: CategoryBlock[] = Array.from(grouped.entries()).map(([name, cats]) => ({
      id: crypto.randomUUID(),
      categoryName: categoryNames.includes(name) ? name : (categoryNames[0] ?? name),
      subItems: cats.map((c) => ({
        id: crypto.randomUUID(),
        description: "",
        rawAmount: c.allocatedAmount > 0 ? formatCurrencyDisplay(c.allocatedAmount) : "",
        currency: tpl.baseCurrency as BudgetCurrency,
      })),
    }));
    setBlocks(newBlocks);
    setPrefillBanner(t.tripNew.usingTemplate(tpl.name));
  }

  const {
    data: employeeList = [],
    isLoading: empLoading,
    isError: isEmpError,
    isFetching: isEmpFetching,
    refetch: refetchEmployees,
  } = useQuery<EmployeeOption[]>({
    queryKey: ["/api/users/list"],
    enabled: !!currentUser,
    queryFn: () => customFetch<EmployeeOption[]>("/api/users/list"),
  });

  const {
    data: employeeLevels = [],
    isError: isLevelsError,
    isFetching: isLevelsFetching,
    refetch: refetchLevels,
  } = useQuery<import("./tripTypes").EmployeeLevel[]>({
    queryKey: ["/api/users/levels"],
    enabled: !!currentUser,
    queryFn: () => customFetch<import("./tripTypes").EmployeeLevel[]>("/api/users/levels"),
  });

  const {
    data: overseasAllowances = [],
    isError: isOverseasError,
    isFetching: isOverseasFetching,
    refetch: refetchOverseas,
  } = useQuery<OverseasAllowanceRow[]>({
    queryKey: ["overseas-allowances"],
    enabled: !!currentUser,
    queryFn: () => customFetch<OverseasAllowanceRow[]>("/api/overseas-allowances"),
    staleTime: 5 * 60 * 1000,
  });

  const [exchangeRates, setExchangeRates] = useState<ExchangeRate[]>(() =>
    initialExchangeRates(cachedUser),
  );
  const [rawRateStrings, setRawRateStrings] = useState<string[]>(() =>
    initialExchangeRates(cachedUser).map((r) =>
      r.rate > 0 ? formatCurrencyDisplay(r.rate) : "",
    ),
  );
  // Tracks the loggedAt date for each rate row if it was seeded from a live
  // exchange-log entry. null means the rate came from a static default or was
  // manually edited by the user.
  const [rateLoggedAt, setRateLoggedAt] = useState<(string | null)[]>(() =>
    initialExchangeRates(cachedUser).map(() => null),
  );

  const {
    data: liveLogRates,
    isLoading: isLiveRatesLoading,
  } = useQuery<Array<{ currency: string; rate: number; loggedAt: string }>>({
    queryKey: ["/api/exchange-rates/latest"],
    enabled: !!currentUser,
    queryFn: () => customFetch<Array<{ currency: string; rate: number; loggedAt: string }>>("/api/exchange-rates/latest"),
    staleTime: 5 * 60 * 1000,
  });

  const liveRatesAppliedRef = useRef(false);

  const [prefillBanner, setPrefillBanner] = useState("");
  const [prefillApplied, setPrefillApplied] = useState(false);
  const [editTripId, setEditTripId] = useState<number | null>(null);

  // Apply live exchange-log rates once available (non-edit mode only)
  useEffect(() => {
    if (!prefillApplied) return;
    if (liveRatesAppliedRef.current) return;
    if (editTripId) {
      // Edit mode already has explicit rates from the trip; don't overwrite.
      liveRatesAppliedRef.current = true;
      return;
    }
    if (!liveLogRates || liveLogRates.length === 0) return;

    liveRatesAppliedRef.current = true;
    const liveMap = new Map(liveLogRates.map((r) => [r.currency, r]));

    setExchangeRates((prev) =>
      prev.map((r) => {
        const live = liveMap.get(r.currency);
        return live && live.rate > 0 ? { ...r, rate: live.rate } : r;
      }),
    );
    setRawRateStrings((prev) =>
      prev.map((raw, idx) => {
        const cur = exchangeRates[idx]?.currency;
        const live = cur ? liveMap.get(cur) : undefined;
        return live && live.rate > 0 ? formatCurrencyDisplay(live.rate) : raw;
      }),
    );
    setRateLoggedAt(
      exchangeRates.map((r) => {
        const live = liveMap.get(r.currency);
        return live && live.rate > 0 ? live.loggedAt : null;
      }),
    );
  }, [prefillApplied, editTripId, liveLogRates, exchangeRates]);

  // Apply prefill from sessionStorage once master categories are loaded
  useEffect(() => {
    if (catsLoading || prefillApplied) return;
    const raw = sessionStorage.getItem(TRIP_PREFILL_KEY);
    if (!raw) {
      setPrefillApplied(true);
      return;
    }
    try {
      const data = JSON.parse(raw);
      if (data.suggestedName) setTripName(data.suggestedName);
      if (data.baseCurrency) setBaseCurrency(data.baseCurrency);
      if (Array.isArray(data.categories) && data.categories.length > 0) {
        // Group flat rows by categoryName → blocks
        const grouped = new Map<string, SubItem[]>();
        // Pre-trip supporting documents are block-level; collect them per
        // category so an edit shows the existing files (add/replace/remove).
        const attachmentsByName = new Map<string, CategoryAttachment[]>();
        for (const c of data.categories as Array<{
          categoryName?: string;
          subItem?: string;
          allocatedAmount?: number;
          currency?: string;
          attachments?: CategoryAttachment[];
        }>) {
          // Keep the trip's stored category name even when it is no longer in
          // the master list (legacy/renamed categories). Coercing it to the
          // first master category silently re-bucketed the rows, forcing the
          // user to re-enter data on every edit.
          const name = c.categoryName || (categoryNames[0] ?? "");
          if (!grouped.has(name)) grouped.set(name, []);
          grouped.get(name)!.push({
            id: crypto.randomUUID(),
            description: c.subItem ?? "",
            rawAmount:
              c.allocatedAmount && c.allocatedAmount > 0
                ? String(c.allocatedAmount)
                : "",
            currency: (BUDGET_CURRENCIES as readonly string[]).includes(
              c.currency ?? "",
            )
              ? (c.currency as BudgetCurrency)
              : "LAK",
          });
          if (c.attachments && c.attachments.length > 0) {
            const existing = attachmentsByName.get(name) ?? [];
            attachmentsByName.set(name, [...existing, ...c.attachments]);
          }
        }
        setBlocks(
          Array.from(grouped.entries()).map(([name, subItems]) => ({
            id: crypto.randomUUID(),
            categoryName: name,
            subItems,
            attachments: attachmentsByName.get(name),
          })),
        );
      }
      if (data.source === "template") setPrefillBanner(t.tripNew.usingTemplate(data.templateName ?? data.suggestedName));
      if (data.source === "upload") setPrefillBanner(t.tripNew.uploadPrefill);
      if (data.source === "edit" && data.editTripId) {
        setEditTripId(data.editTripId as number);
        if (data.tripName) setTripName(data.tripName as string);
        if (data.destination) {
          const dest = data.destination as string;
          // Use deterministic list membership instead of string heuristics
          setDestType(LAO_PROVINCES.includes(dest) ? "domestic" : "international");
          setSelectedDest(dest);
        }
        if (data.startDate) {
          const s = data.startDate as string;
          setStartDate(s.includes("T") ? s.split("T")[0] : s);
        }
        if (data.endDate) {
          const en = data.endDate as string;
          setEndDate(en.includes("T") ? en.split("T")[0] : en);
        }
        if (data.baseCurrency) setBaseCurrency(data.baseCurrency as string);
        if (Array.isArray(data.exchangeRates) && data.exchangeRates.length > 0) {
          const rates = data.exchangeRates as ExchangeRate[];
          setExchangeRates(rates);
          setRawRateStrings(rates.map((r) => (r.rate > 0 ? formatCurrencyDisplay(r.rate) : "")));
          setRateLoggedAt(rates.map(() => null));
        }
        if (data.noBillLimitLak != null) {
          setNoBillLimitLak(String(data.noBillLimitLak));
        }
        setPrefillBanner(t.tripNew.editModeBanner);
      }
    } catch {
      // invalid sessionStorage JSON — ignore
    }
    setPrefillApplied(true);
  }, [catsLoading, categoryNames, prefillApplied]);

  // ── Restore participants for edit mode once employee list is loaded ──────
  useEffect(() => {
    if (!prefillApplied || empLoading || participants.length > 0) return;
    const raw = sessionStorage.getItem(TRIP_PREFILL_KEY);
    if (!raw) return;
    try {
      const data = JSON.parse(raw);
      if (data.source !== "edit" || !Array.isArray(data.participants) || data.participants.length === 0) return;
      const restored: Participant[] = (
        data.participants as Array<{
          userId: number | null;
          userName: string;
          role: string;
          accommodationRate: number;
          levelNumber: number | null;
          perDiemRate?: number | null;
          isExternalGuest?: boolean | null;
        }>
      ).map((p) => {
        const emp = employeeList.find((e) => e.id === p.userId);
        return {
          id: crypto.randomUUID(),
          userId: p.userId,
          userName: p.userName,
          role: emp?.role ?? p.role,
          perDiemRate: emp?.perDiemRate ?? p.perDiemRate ?? 0,
          accommodationRate: emp?.accommodationRate ?? p.accommodationRate,
          levelNumber: emp?.levelNumber ?? p.levelNumber,
          isExternalGuest: p.isExternalGuest ?? p.userId === null,
          gender: emp?.gender,
        };
      });
      if (restored.length > 0) setParticipants(restored);
    } catch {
      // ignore
    }
  }, [prefillApplied, empLoading, employeeList, participants.length]);

  // ── Auto-calc: re-populate Per Diem / Accommodation blocks when participants or dates change ──
  const availableCurrencies = useMemo(
    () => ["LAK", ...exchangeRates.map((r) => r.currency)],
    [exchangeRates],
  );

  const hasPresident = useMemo(
    () => participants.some((p) => (p.levelNumber ?? 0) === 8),
    [participants],
  );

  // Tracks the previous roster (participant id → name) so the recompute effect
  // can tell "user deleted this traveller's row" (keep it deleted) apart from
  // "traveller was just added / renamed" (generate their row).
  const prevParticipantNamesRef = useRef<Map<string, string> | null>(null);

  // Auto-populated rows the user explicitly DELETED during this form session,
  // per person-auto category (per-diem / flight / visa). Any later recompute —
  // date change, currency/rate change, destination switch, overseas-allowance
  // load, or a category switch away and back — must never silently re-add a
  // deleted traveller's row. Deleting a row is final for the session; only
  // re-adding the participant (after removing them) or manually re-creating
  // the row brings it back.
  //
  // Markers are keyed by PARTICIPANT ID (auto rows carry the stable
  // `${participantId}-auto` id), so two travellers who share the same display
  // name never suppress each other's rows. The display name is used only as a
  // fallback for legacy rows loaded in edit mode, which carry fresh UUIDs.
  const deletedAutoKeysRef = useRef<Map<string, Set<string>>>(new Map());

  // Shared with the server-side per-diem name matcher so the deleted-row
  // marker keys can never drift from how the API matches traveller names.
  const stripAutoRowSuffix = stripPerDiemNameMarkers;

  /** Participant id for a stable auto-row id (`${pid}-auto`), else null. */
  const pidFromRowId = (id: string): string | null =>
    id.endsWith("-auto") ? id.slice(0, -"-auto".length) : null;

  function isUserDeletedAutoRow(
    categoryName: string,
    row: { id: string; description: string },
  ): boolean {
    const set = deletedAutoKeysRef.current.get(categoryName);
    if (!set) return false;
    const pid = pidFromRowId(row.id);
    if (pid && set.has(pid)) return true;
    return set.has(stripAutoRowSuffix(row.description));
  }

  useEffect(() => {
    const tripDays = computeTripDays(startDate, endDate);
    const tripNights = computeTripNights(startDate, endDate);
    const prevNames = prevParticipantNamesRef.current;
    prevParticipantNamesRef.current = new Map(
      participants.map((p) => [p.id, p.userName || "—"]),
    );
    // A traveller REMOVED from the roster forgets their "deleted row" marker:
    // if they are re-added later they count as a genuinely new participant and
    // get a fresh auto row (per the task rule "new participants still get rows").
    if (prevNames) {
      const currentIds = new Set(participants.map((p) => p.id));
      const currentNames = new Set(participants.map((p) => p.userName || "—"));
      for (const [pid, name] of prevNames) {
        if (!currentIds.has(pid)) {
          for (const set of deletedAutoKeysRef.current.values()) {
            set.delete(pid);
            // Only drop the legacy name-keyed marker when NO remaining
            // participant still carries that name — otherwise removing one of
            // two same-named travellers would revive the other's deleted row.
            if (!currentNames.has(name)) set.delete(name);
          }
        }
      }
    }
    setBlocks((prev) => {
      const next = prev.map((block) => {
        // Accommodation: when the participant SET changes (someone added or
        // removed) re-run the auto room assignment. When the set is unchanged,
        // only recompute amounts so manual overrides (room moves / type) survive.
        if (block.categoryName === ACCOMMODATION_CATEGORY) {
          const validIds = participants.filter((p) => p.userName.length > 0).map((p) => p.id);
          const assignedIds = new Set<string>();
          block.subItems.forEach((r) =>
            (r.roomOccupantIds ?? []).forEach((id) => {
              if (id) assignedIds.add(id);
            }),
          );
          const sameSet =
            assignedIds.size === validIds.length && validIds.every((id) => assignedIds.has(id));

          if (!sameSet) {
            let autoRooms = autoAssignRooms(participants, tripNights, destType);
            if (destType === "international") {
              // Overseas room amounts are manual. When the participant set
              // changes, rooms are re-assigned. Strategy:
              //  1. Rooms whose occupant set (and thus deterministic id) is
              //     unchanged carry their typed amount forward as-is.
              //  2. Amounts from rooms that no longer exist ("orphaned") are
              //     summed and distributed evenly across the new rooms that
              //     didn't get a direct carry-over, so the planner's trip-level
              //     total is never silently discarded.
              const prevItems = block.subItems;
              const matchedPrevIds = new Set<string>();

              // Canonical occupant-name key for a room: sorted, comma-joined.
              // Saved plan rows label accommodation sub-items with the room's
              // occupant names ("Mr A, Ms B"), so edit-mode rows (fresh UUIDs,
              // no roomOccupantIds) can still be matched back to their room.
              const roomNameKey = (r: SubItem) =>
                (r.roomOccupantIds ?? [])
                  .filter((id) => id !== "")
                  .map((id) => participants.find((p) => p.id === id)?.userName)
                  .filter((n): n is string => !!n && n.trim().length > 0)
                  .map((n) => n.trim())
                  .sort()
                  .join(", ");
              const labelNameKey = (label: string) =>
                label
                  .split(",")
                  .map((n) => n.trim())
                  .filter((n) => n.length > 0)
                  .sort()
                  .join(", ");

              const firstPass = autoRooms.map((r) => {
                const prevRoom = prevItems.find((s) => s.id === r.id);
                if (prevRoom?.rawAmount) {
                  matchedPrevIds.add(prevRoom.id);
                  return { ...r, rawAmount: prevRoom.rawAmount };
                }
                // Fall back to matching by occupant names: edit-mode prefill
                // rows carry the saved sub-item label instead of a
                // deterministic id. Without this, EVERY typed room amount was
                // treated as "orphaned" on the first recompute after opening
                // the edit page and redistributed evenly across all rooms
                // (446/167/159 became 257.33 × 3).
                const key = roomNameKey(r);
                if (key) {
                  const byName = prevItems.find(
                    (s) =>
                      !matchedPrevIds.has(s.id) &&
                      s.rawAmount &&
                      labelNameKey(s.description) === key,
                  );
                  if (byName) {
                    matchedPrevIds.add(byName.id);
                    return { ...r, rawAmount: byName.rawAmount };
                  }
                }
                return r;
              });

              const orphanedTotal = prevItems
                .filter((s) => !matchedPrevIds.has(s.id) && s.rawAmount)
                .reduce((sum, s) => {
                  const v = parseFloat((s.rawAmount ?? "").replace(/,/g, "")) || 0;
                  return sum + v;
                }, 0);

              const unmatched = firstPass.filter((r) => !r.rawAmount);
              if (orphanedTotal > 0 && unmatched.length > 0) {
                const perRoom = (orphanedTotal / unmatched.length).toFixed(2);
                const unmatchedIds = new Set(unmatched.map((r) => r.id));
                autoRooms = firstPass.map((r) =>
                  unmatchedIds.has(r.id) ? { ...r, rawAmount: perRoom } : r,
                );
              } else {
                autoRooms = firstPass;
              }
            }
            const roomsChanged =
              autoRooms.length !== block.subItems.length ||
              autoRooms.some(
                (r, i) =>
                  r.id !== block.subItems[i]?.id || r.rawAmount !== block.subItems[i]?.rawAmount,
              );
            return roomsChanged ? { ...block, subItems: autoRooms } : block;
          }

          const newRooms = block.subItems.map((room) => {
            const { rawAmount, currency } = computeRoomSubItemAmount(
              room, participants, tripNights, destType,
            );
            if (rawAmount === room.rawAmount && currency === room.currency) return room;
            return { ...room, rawAmount, currency };
          });
          const changed = newRooms.some((r, i) => r !== block.subItems[i]);
          return changed ? { ...block, subItems: newRooms } : block;
        }
        if (!isPersonAutoCategory(block.categoryName) || participants.length === 0) return block;
        const regenerated = getAutoSubItems(
          block.categoryName, participants, tripDays, destType, selectedDest, overseasAllowances, block.subItems,
        );
        // Respect user deletions: a traveller row the planner removed from this
        // block must NOT be silently re-added on a date/roster recompute.
        // (The 70% president rule is unaffected — getAutoSubItems still sees
        // the full roster; only the deleted traveller's own row is dropped.)
        const newSubItems = regenerated.filter((s) => {
          // A row the user explicitly deleted this session stays deleted, no
          // matter which recompute path tries to bring it back. This marker
          // set is the ONLY deletion signal: inferring deletion from a row's
          // mere absence (the old prevNames heuristic) wrongly suppressed
          // rows that were absent for other reasons — e.g. a president whose
          // per-diem rate was 0/unavailable at the moment they were added
          // (domestic rate unset, overseas allowances still loading) never
          // got a row back once the real rate arrived, so the CREATED plan
          // silently lost their budget line while the server generator still
          // produced their expense → false "over budget".
          return !isUserDeletedAutoRow(block.categoryName, s);
        });
        // Only replace if something actually changed to avoid re-render loops
        const subsChanged =
          newSubItems.length !== block.subItems.length ||
          newSubItems.some(
            (s, i) =>
              s.id !== block.subItems[i]?.id ||
              s.description !== block.subItems[i]?.description ||
              s.rawAmount !== block.subItems[i]?.rawAmount,
          );
        return subsChanged ? { ...block, subItems: newSubItems } : block;
      });
      // Bail out if nothing changed — prevents React re-render loop
      return next.some((b, i) => b !== prev[i]) ? next : prev;
    });
  }, [participants, startDate, endDate, destType, selectedDest, overseasAllowances]);

  // ── DnD sensors (mouse + touch) ───────────────────────────────────────
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setBlocks((prev) => {
      const oldIndex = prev.findIndex((b) => b.id === active.id);
      const newIndex = prev.findIndex((b) => b.id === over.id);
      return arrayMove(prev, oldIndex, newIndex);
    });
  }

  // ── Category blocks helpers ────────────────────────────────────────────
  const usedCategories = blocks.map((b) => b.categoryName);
  const availableToAdd = categoryNames.filter((n) => !usedCategories.includes(n));

  /**
   * Build a fresh block for the given category, mirroring the auto-population
   * rules: accommodation auto-assigns rooms (L7/L8 private, L1-L6 shared by
   * gender), person-auto categories get per-participant rows, everything else
   * starts with a single blank row.
   */
  function makeBlockForCategory(categoryName: string): CategoryBlock {
    if (categoryName === ACCOMMODATION_CATEGORY) {
      const tripNights = computeTripNights(startDate, endDate);
      const autoRooms = autoAssignRooms(participants, tripNights, destType);
      return { id: crypto.randomUUID(), categoryName, subItems: autoRooms };
    }
    if (isPersonAutoCategory(categoryName) && participants.length > 0) {
      const tripDays = computeTripDays(startDate, endDate);
      const autoSubItems = getAutoSubItems(categoryName, participants, tripDays, destType, selectedDest, overseasAllowances);
      return { id: crypto.randomUUID(), categoryName, subItems: autoSubItems };
    }
    return emptyBlock(categoryName);
  }

  function addBlock() {
    const firstFree = availableToAdd[0] ?? "";
    setBlocks((prev) => [...prev, makeBlockForCategory(firstFree)]);
  }

  // ── Default seeding: on a fresh create, show ALL master categories ──────
  // The user removes the ones they don't need (and can re-add via the
  // "add category" button). Runs exactly once, only when nothing else
  // (edit mode, sessionStorage prefill, template) populated the blocks.
  const defaultBlocksSeededRef = useRef(false);
  useEffect(() => {
    if (defaultBlocksSeededRef.current) return;
    if (!prefillApplied || catsLoading || categoryNames.length === 0) return;
    defaultBlocksSeededRef.current = true;
    if (editTripId || blocks.length > 0) return; // prefill/edit already filled them
    setBlocks(categoryNames.map((name) => makeBlockForCategory(name)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillApplied, catsLoading, categoryNames, editTripId, blocks.length]);

  // Switch the trip between domestic and international. Accommodation behaves
  // differently per destination, so reset its room amounts on a switch:
  //  - international → blank (manual USD totals the planner types per room)
  //  - domestic      → restore the auto-computed nightly LAK totals
  // Room layout (who shares which room) is preserved across the switch.
  function changeDestType(newType: DestinationType) {
    setDestType(newType);
    setSelectedDest("");
    const tripNights = computeTripNights(startDate, endDate);
    setBlocks((prev) =>
      prev.map((block) => {
        if (block.categoryName !== ACCOMMODATION_CATEGORY) return block;
        const rooms = block.subItems.map((room) => {
          if (newType === "international") {
            return { ...room, rawAmount: "", currency: "USD" as BudgetCurrency };
          }
          const { rawAmount, currency } = computeRoomSubItemAmount(
            room, participants, tripNights, "domestic",
          );
          return { ...room, rawAmount, currency };
        });
        return { ...block, subItems: rooms };
      }),
    );
  }

  function updateBlock(idx: number, updated: CategoryBlock) {
    // Bug 3: use functional setBlocks so we always read the freshest prev state
    // and never accidentally carry old sub-items from a previous category.
    setBlocks((prev) => {
      const old = prev[idx];
      // No category change → just patch the block (sub-item edits, etc.)
      if (!old || updated.categoryName === old.categoryName) {
        // Record explicit row deletions on person-auto categories so no later
        // recompute silently re-adds them; a manually re-added name is
        // un-marked again.
        if (old && isPersonAutoCategory(old.categoryName)) {
          // Diff by ROW ID so two same-named travellers never suppress each
          // other: a removed auto row is marked by its participant id; only
          // legacy rows (fresh UUIDs from edit mode) fall back to the name.
          const newIds = new Set(updated.subItems.map((s) => s.id));
          let set = deletedAutoKeysRef.current.get(old.categoryName);
          for (const s of old.subItems) {
            if (newIds.has(s.id)) continue;
            const key = pidFromRowId(s.id) ?? stripAutoRowSuffix(s.description);
            if (!key) continue;
            if (!set) {
              set = new Set();
              deletedAutoKeysRef.current.set(old.categoryName, set);
            }
            set.add(key);
          }
          // A row present in the updated block un-marks its traveller (e.g.
          // the planner manually re-added the row).
          if (set) {
            for (const s of updated.subItems) {
              const pid = pidFromRowId(s.id);
              if (pid) set.delete(pid);
              const name = stripAutoRowSuffix(s.description);
              if (!name) continue;
              set.delete(name);
              // A manually re-created row carries a fresh UUID; map its name
              // back to a participant id ONLY when the name is unambiguous.
              if (!pid) {
                const matches = participants.filter(
                  (p) => (p.userName || "—") === name,
                );
                if (matches.length === 1) set.delete(matches[0].id);
              }
            }
          }
        }
        return prev.map((b, i) => (i === idx ? updated : b));
      }
      // ── Category changed → always clear old sub-items ──────────────────
      if (updated.categoryName === ACCOMMODATION_CATEGORY) {
        // Auto-assign rooms for the new accommodation block (clears any
        // sub-items carried over from the previous category type first).
        const tripNights = computeTripNights(startDate, endDate);
        const autoRooms = autoAssignRooms(participants, tripNights, destType);
        return prev.map((b, i) => (i === idx ? { ...updated, subItems: autoRooms } : b));
      }
      if (isPersonAutoCategory(updated.categoryName) && participants.length > 0) {
        const tripDays = computeTripDays(startDate, endDate);
        // Do NOT pass existingSubItems — start fresh so amounts from the
        // previous category never bleed into the new one (Bug 3).
        const autoSubItems = getAutoSubItems(
          updated.categoryName, participants, tripDays, destType, selectedDest, overseasAllowances,
        ).filter((s) => !isUserDeletedAutoRow(updated.categoryName, s));
        return prev.map((b, i) => (i === idx ? { ...updated, subItems: autoSubItems } : b));
      }
      // Person-type with no participants yet → empty rows
      // Text / generic category → one blank row
      const newSubItems = isPersonAutoCategory(updated.categoryName) ? [] : [emptySubItem()];
      return prev.map((b, i) => (i === idx ? { ...updated, subItems: newSubItems } : b));
    });
  }

  function removeBlock(idx: number) {
    setBlocks((prev) => {
      // Deleting the whole category is an explicit act: forget any per-row
      // deletion markers so re-adding the category starts fresh for everyone.
      const removed = prev[idx];
      if (removed) deletedAutoKeysRef.current.delete(removed.categoryName);
      return prev.filter((_, i) => i !== idx);
    });
  }

  // ── Pre-save summary computation ──────────────────────────────────────
  const summary = useMemo(() => {
    const perCurrency = new Map<string, number>();
    let lakTotal = 0;

    for (const block of blocks) {
      for (const item of block.subItems) {
        const amt = parseCurrencyInput(item.rawAmount);
        if (!amt) continue;
        perCurrency.set(item.currency, (perCurrency.get(item.currency) ?? 0) + amt);

        if (item.currency === "LAK") {
          lakTotal += amt;
        } else {
          const rate = exchangeRates.find((r) => r.currency === item.currency)?.rate ?? 0;
          lakTotal += amt * rate;
        }
      }
    }

    return { perCurrency, lakTotal };
  }, [blocks, exchangeRates]);

  const hasBudget = summary.perCurrency.size > 0;

  // ── Submission ────────────────────────────────────────────────────────
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tripName.trim()) {
      toast({ variant: "destructive", title: t.tripNew.validateTripName });
      return;
    }
    if (!selectedDest) {
      toast({ variant: "destructive", title: t.tripNew.validateDestination });
      return;
    }
    if (exchangeRates.some((r) => !r.currency || !(r.rate > 0))) {
      toast({
        variant: "destructive",
        title: t.tripNew.validateRateTitle,
        description: t.tripNew.validateRateDesc,
      });
      return;
    }
    // Blocks are pre-seeded with every master category on a fresh create, so
    // fully-empty blocks (no description AND no amount) are silently dropped
    // at submit time. Only require an amount when the user actually typed
    // something into a sub-item — same rule the flatten below uses.
    const hasAnyContent = blocks.some((block) =>
      block.subItems.some(
        (item) => item.description.trim() || parseCurrencyInput(item.rawAmount) > 0,
      ),
    );
    if (hasAnyContent) {
      const hasAnyAmount = blocks.some((block) =>
        block.subItems.some((item) => parseCurrencyInput(item.rawAmount) > 0),
      );
      if (!hasAnyAmount) {
        toast({
          variant: "destructive",
          title: t.tripNew.validateBudgetTitle,
          description: t.tripNew.validateBudgetDesc,
        });
        return;
      }
    }

    // Flatten blocks → category rows
    const categories = blocks.flatMap((block, bIdx) => {
      const rows = block.subItems
        .filter((item) => item.description.trim() || parseCurrencyInput(item.rawAmount) > 0)
        .map((item, sIdx) => {
          // Accommodation rooms have no free-typed description — derive the
          // sub-item label from the room's occupants so the category summary
          // shows traveller names ("Mr A, Ms B") instead of numeric codes
          // ("3.1"), and so recorded room expenses can be matched back to the
          // right room by its occupants.
          const roomNames =
            block.categoryName === ACCOMMODATION_CATEGORY
              ? (item.roomOccupantIds ?? [])
                  .filter((id) => id !== "")
                  .map((id) => participants.find((p) => p.id === id)?.userName)
                  .filter((n): n is string => !!n && n.trim().length > 0)
                  .join(", ")
              : "";
          return {
            categoryName: block.categoryName,
            subItem:
              item.description.trim() || roomNames || `${bIdx + 1}.${sIdx + 1}`,
            allocatedAmount: parseCurrencyInput(item.rawAmount),
            currency: item.currency,
          } as {
            categoryName: string;
            subItem: string;
            allocatedAmount: number;
            currency: typeof item.currency;
            attachments?: { fileType: string; fileUrl: string }[];
          };
        });
      // Pre-trip supporting documents are captured at the block level. Carry
      // them on EVERY budget row of the block so the server links the doc to
      // each person's auto-generated pre-trip ("already paid") expense — that
      // way every traveller's row is marked "with receipt", not just the first.
      if (block.attachments && block.attachments.length > 0 && rows.length > 0) {
        const blockAttachments = block.attachments.map((a) => ({
          fileType: a.fileType,
          fileUrl: a.fileUrl,
        }));
        for (const row of rows) {
          row.attachments = blockAttachments.map((a) => ({ ...a }));
        }
      }
      return rows;
    });

    const parsedNoBillLimit = noBillLimitLak.trim() ? parseCurrencyInput(noBillLimitLak) : null;

    if (editTripId) {
      updateMutation.mutate({
        tripId: editTripId,
        data: {
          tripName: tripName.trim(),
          destination: selectedDest,
          // Send the picked date as a plain YYYY-MM-DD string. Converting via
          // parseLocalDate(...).toISOString() shifts local midnight to UTC —
          // in UTC+7 (Laos) that lands on the PREVIOUS day, so the server's
          // toDateOnly() stored the day before the one the user picked and
          // date edits appeared to "not save".
          startDate,
          endDate,
          baseCurrency,
          exchangeRates,
          replaceCategories: categories,
          noBillLimitLak: parsedNoBillLimit,
          participants: participants.map((p) => ({
            userId: p.userId ?? null,
            userName: p.userName,
            role: p.role,
            accommodationRate: p.accommodationRate,
            levelNumber: p.levelNumber ?? null,
            perDiemRate: p.perDiemRate ?? null,
            isExternalGuest: p.isExternalGuest ?? p.userId === null,
          })),
        },
      });
    } else {
      createMutation.mutate({
        data: {
          tripName: tripName.trim(),
          destination: selectedDest,
          // Plain YYYY-MM-DD — see the comment on the update payload above.
          startDate,
          endDate,
          baseCurrency,
          status: "ACTIVE" as TripInputStatus,
          categories,
          exchangeRates,
          noBillLimitLak: parsedNoBillLimit,
          participants: participants.map((p) => ({
            userId: p.userId ?? null,
            userName: p.userName,
            role: p.role,
            accommodationRate: p.accommodationRate,
            levelNumber: p.levelNumber ?? null,
            perDiemRate: p.perDiemRate ?? null,
            isExternalGuest: p.isExternalGuest ?? p.userId === null,
          })),
        },
      });
    }
  };

  return (
    <div className="space-y-4 pb-48 animate-in fade-in slide-in-from-bottom-4 duration-400">
      {/* Header */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => setLocation("/trips")}
          className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-muted"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-xl font-bold">{editTripId ? t.tripNew.editTitle : t.tripNew.createTitle}</h1>
      </div>

      {prefillBanner && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-primary/10 border border-primary/20 text-sm text-primary font-medium">
          <span>✓</span>
          {prefillBanner}
        </div>
      )}

      {!editTripId && templates.length > 0 && (
        <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-muted/40 border border-border/60">
          <LayoutTemplate className="w-4 h-4 text-muted-foreground shrink-0" />
          <Select
            value=""
            onValueChange={(v) => { if (v) applyTemplate(v); }}
          >
            <SelectTrigger className="flex-1 h-8 text-sm border-none bg-transparent shadow-none focus:ring-0 pl-0">
              <SelectValue placeholder={t.tripNew.templatePlaceholder} />
            </SelectTrigger>
            <SelectContent>
              {templates.map((tpl) => (
                <SelectItem key={tpl.id} value={tpl.id}>
                  <span className="font-medium">{tpl.name}</span>
                  <span className="ml-2 text-xs text-muted-foreground">{t.tripNew.templateCategoryCount(tpl.baseCurrency, tpl.categories.length)}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* ── Trip Info ─────────────────────────────────────────────── */}
        <Card>
          <CardContent className="p-4 space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                {t.tripNew.tripNameLabel}
              </Label>
              <Input
                value={tripName}
                onChange={(e) => setTripName(e.target.value)}
                placeholder={t.tripNew.tripNamePlaceholder}
                required
              />
            </div>

            {/* Destination type toggle */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                {t.tripNew.destinationLabel}
              </Label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => changeDestType("domestic")}
                  className={`flex-1 flex items-center justify-center gap-2 h-10 rounded-xl border text-sm font-semibold transition-all ${
                    destType === "domestic"
                      ? "bg-primary text-primary-foreground border-primary"
                      : "border-border text-muted-foreground hover:border-primary/40"
                  }`}
                >
                  <MapPin className="w-4 h-4" />
                  {t.tripNew.domestic}
                </button>
                <button
                  type="button"
                  onClick={() => changeDestType("international")}
                  className={`flex-1 flex items-center justify-center gap-2 h-10 rounded-xl border text-sm font-semibold transition-all ${
                    destType === "international"
                      ? "bg-primary text-primary-foreground border-primary"
                      : "border-border text-muted-foreground hover:border-primary/40"
                  }`}
                >
                  <Globe className="w-4 h-4" />
                  {t.tripNew.international}
                </button>
              </div>

              {/* key: force a full remount when the domestic/international
                  toggle changes. Radix Select does not refresh the trigger's
                  display text when `value` is set programmatically while the
                  item list is swapped in the same render (edit-mode prefill
                  sets destType AND selectedDest together), so the trigger kept
                  showing the placeholder even though the saved country was
                  restored. Remounting lets Radix pick up the value with the
                  correct item list present from the start. */}
              <Select key={destType} value={selectedDest} onValueChange={setSelectedDest}>
                <SelectTrigger className="h-10">
                  <SelectValue
                    placeholder={
                      destType === "domestic" ? t.tripNew.selectProvince : t.tripNew.selectCountry
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {/* Legacy trips (e.g. created before the fixed destination
                      list, or on mobile's free-text input) can carry a value
                      not present in the list. Offer it as an extra option so
                      the edit form still SHOWS the stored destination instead
                      of rendering an empty select. */}
                  {selectedDest &&
                    !(destType === "domestic" ? LAO_PROVINCES : INTERNATIONAL_DESTINATIONS).includes(
                      selectedDest,
                    ) && (
                      <SelectItem key={selectedDest} value={selectedDest}>
                        {localizeDestination(selectedDest, lang)}
                      </SelectItem>
                    )}
                  {(destType === "domestic" ? LAO_PROVINCES : INTERNATIONAL_DESTINATIONS).map(
                    (place) => (
                      <SelectItem key={place} value={place}>
                        {localizeDestination(place, lang)}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>

              {destType === "international" && selectedDest && (
                <p className="text-xs text-muted-foreground mt-1.5">
                  {t.tripNew.tripCodeLabel}{" "}
                  <span className="font-mono font-semibold text-foreground">
                    AIDC-{getCountryCodePreview(selectedDest)}-{startDate.slice(2, 4)}-XXX
                  </span>{" "}
                  <span className="text-muted-foreground">{t.tripNew.tripCodeAuto}</span>
                </p>
              )}

              {destType === "domestic" && selectedDest === "ນະຄອນຫຼວງວຽງຈັນ" && (
                <p className="text-xs text-muted-foreground mt-1.5">
                  {t.tripNew.vientianeNote}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <DateField
                label={t.tripNew.startDate}
                value={startDate}
                onChange={(v) => {
                  setStartDate(v);
                  // Start date is free (past or future). Keep the range valid:
                  // if the new start is after the current end, push end to match.
                  if (endDate && v && endDate < v) setEndDate(v);
                }}
              />
              <DateField
                label={t.tripNew.endDate}
                value={endDate}
                onChange={setEndDate}
                minDate={startDate}
              />
            </div>

            {/* No-bill spending cap — admin/super-admin only */}
            {canSetNoBillLimit && (
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  {t.tripNew.noBillLimitLabel}
                </Label>
                <Input
                  inputMode="decimal"
                  placeholder={t.tripNew.noBillLimitPlaceholder}
                  value={noBillLimitLak}
                  onChange={(e) => setNoBillLimitLak(e.target.value)}
                  onFocus={(e) => setNoBillLimitLak(e.target.value.replace(/,/g, ""))}
                  onBlur={() => {
                    const parsed = parseCurrencyInput(noBillLimitLak);
                    setNoBillLimitLak(parsed > 0 ? formatCurrencyBlur(noBillLimitLak) : "");
                  }}
                  className="font-mono"
                  data-testid="input-no-bill-limit"
                />
                <p className="text-xs text-muted-foreground">
                  {t.tripNew.noBillLimitHint}
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* ── Exchange Rates ────────────────────────────────────────── */}
        <Card>
          <CardContent className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <div>
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-bold">{t.tripNew.exchangeRatesTitle}</p>
                  {isLiveRatesLoading && !editTripId && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">{t.tripNew.exchangeRatesHint}</p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="button-add-rate"
                onClick={() => {
                  const liveUsdEntry = liveLogRates?.find((r) => r.currency === "USD");
                  const liveUsd = liveUsdEntry && liveUsdEntry.rate > 0 ? liveUsdEntry : null;
                  const defaultRate = liveUsd
                    ? liveUsd.rate
                    : (FALLBACK_RATES.find((r) => r.currency === "USD")?.rate ?? 0);
                  setExchangeRates([...exchangeRates, { currency: "USD", rate: defaultRate }]);
                  setRawRateStrings([...rawRateStrings, defaultRate > 0 ? formatCurrencyDisplay(defaultRate) : ""]);
                  setRateLoggedAt([...rateLoggedAt, liveUsd ? liveUsd.loggedAt : null]);
                }}
                className="shrink-0"
              >
                <Plus className="w-4 h-4 mr-1" />
                {t.common.add}
              </Button>
            </div>

            {exchangeRates.length === 0 && (
              <p className="text-xs text-muted-foreground">
                {t.tripNew.noExchangeRates}
              </p>
            )}

            {exchangeRates.map((rate, idx) => (
              <div key={idx} className="space-y-1">
                <div className="flex gap-2 items-center">
                <Select
                  value={rate.currency}
                  onValueChange={(v) => {
                    const next = [...exchangeRates];
                    const liveMap = new Map((liveLogRates ?? []).map((r) => [r.currency, r.rate]));
                    const liveRate = liveMap.get(v);
                    const fallbackRate = DEFAULT_EXCHANGE_RATES[v];
                    // Prefer the live log rate, then the per-currency static fallback.
                    const candidateRate =
                      liveRate && liveRate > 0 ? liveRate : fallbackRate;
                    // Only reseed the field if it's empty or still holds an
                    // auto-seeded value (i.e. the user hasn't typed something custom).
                    const currentRaw = rawRateStrings[idx] ?? "";
                    const isDefaultValue =
                      Object.values(DEFAULT_EXCHANGE_RATES).some(
                        (r) => currentRaw === formatCurrencyDisplay(r),
                      ) ||
                      (liveLogRates ?? []).some((r) => currentRaw === formatCurrencyDisplay(r.rate));
                    const currentRateIsEmpty = !(next[idx].rate > 0);
                    const isAutoSeeded = currentRateIsEmpty || isDefaultValue;
                    // When auto-seeded, replace with the new currency's candidate
                    // rate — or clear the field entirely when no rate is known.
                    // Never carry the previous currency's auto-seeded rate over.
                    const shouldPrefill = isAutoSeeded && candidateRate !== undefined && candidateRate > 0;
                    const newRate = shouldPrefill
                      ? candidateRate
                      : isAutoSeeded
                        ? 0
                        : next[idx].rate;
                    next[idx] = { ...next[idx], currency: v, rate: newRate };
                    setExchangeRates(next);
                    if (isAutoSeeded) {
                      const nextRaw = [...rawRateStrings];
                      nextRaw[idx] = shouldPrefill ? formatCurrencyDisplay(candidateRate) : "";
                      setRawRateStrings(nextRaw);
                    }
                    // Update log-source indicator: only show badge when the live
                    // rate was actually applied (shouldPrefill=true and a log
                    // entry exists). If the user's existing rate was preserved
                    // (shouldPrefill=false), clear the badge — the value wasn't
                    // seeded from the log for this currency switch.
                    const liveEntry = liveLogRates?.find((r) => r.currency === v);
                    const nextLoggedAt = [...rateLoggedAt];
                    nextLoggedAt[idx] =
                      shouldPrefill && liveEntry && liveEntry.rate > 0
                        ? liveEntry.loggedAt
                        : null;
                    setRateLoggedAt(nextLoggedAt);
                  }}
                >
                  <SelectTrigger className="w-24" data-testid={`select-rate-currency-${idx}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EXCHANGE_RATE_CURRENCIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  inputMode="decimal"
                  placeholder={t.tripNew.ratePlaceholder}
                  value={rawRateStrings[idx] ?? ""}
                  data-testid={`input-rate-value-${idx}`}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const nextRaw = [...rawRateStrings];
                    nextRaw[idx] = raw;
                    setRawRateStrings(nextRaw);
                    const nextRates = [...exchangeRates];
                    nextRates[idx] = { ...nextRates[idx], rate: parseCurrencyInput(raw) };
                    setExchangeRates(nextRates);
                    // Manual edit locks out any future live-rate overwrite and
                    // clears the log-source indicator for this row.
                    liveRatesAppliedRef.current = true;
                    const nextLoggedAt = [...rateLoggedAt];
                    nextLoggedAt[idx] = null;
                    setRateLoggedAt(nextLoggedAt);
                  }}
                  onFocus={(e) => {
                    const stripped = e.target.value.replace(/,/g, "");
                    const next = [...rawRateStrings];
                    next[idx] = stripped;
                    setRawRateStrings(next);
                  }}
                  onBlur={() => {
                    const formatted = formatCurrencyBlur(rawRateStrings[idx] ?? "");
                    const next = [...rawRateStrings];
                    next[idx] = formatted;
                    setRawRateStrings(next);
                  }}
                  className="font-mono"
                />
                <button
                  type="button"
                  onClick={() => {
                    setExchangeRates(exchangeRates.filter((_, i) => i !== idx));
                    setRawRateStrings(rawRateStrings.filter((_, i) => i !== idx));
                    setRateLoggedAt(rateLoggedAt.filter((_, i) => i !== idx));
                  }}
                  className="w-8 h-8 shrink-0 flex items-center justify-center rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                </div>
                {rateLoggedAt[idx] && (
                  <p data-testid={`hint-rate-logged-at-${idx}`} className="text-xs text-muted-foreground pl-[104px]">
                    {t.tripNew.rateFromLog(formatRateDate(rateLoggedAt[idx]!))}
                  </p>
                )}
              </div>
            ))}
          </CardContent>
        </Card>

        {/* ── Participants ──────────────────────────────────────────── */}
        {(isEmpError || isLevelsError || isOverseasError) && (
          <div role="alert" data-testid="participant-data-error" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-destructive">{t.tripNew.participantsLoadError}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {isEmpError && t.tripNew.errPartEmployees}
                {isEmpError && (isLevelsError || isOverseasError) && " · "}
                {isLevelsError && t.tripNew.errPartLevels}
                {isLevelsError && isOverseasError && " · "}
                {isOverseasError && t.tripNew.errPartOverseas}
                {" "}{t.tripNew.loadFailedSuffix}
              </p>
            </div>
            <button
              type="button"
              data-testid="participant-data-retry"
              disabled={isEmpFetching || isLevelsFetching || isOverseasFetching}
              onClick={() => {
                if (isEmpError) void refetchEmployees();
                if (isLevelsError) void refetchLevels();
                if (isOverseasError) void refetchOverseas();
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-card text-xs font-semibold hover:bg-muted transition-colors disabled:opacity-60 shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              {t.common.retry}
            </button>
          </div>
        )}
        <ParticipantSelector
          participants={participants}
          onChange={setParticipants}
          employees={employeeList}
          levels={employeeLevels}
          isLoading={empLoading}
          isAdmin={isAdmin}
          destType={destType}
          destination={selectedDest}
          overseasAllowances={overseasAllowances}
        />

        {/* ── Budget Category Blocks ────────────────────────────────── */}
        <div className="space-y-3">
          <div className="flex justify-between items-center">
            <div>
              <p className="text-sm font-bold">{t.tripNew.budgetItemsTitle}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t.tripNew.budgetItemsHint}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addBlock}
              disabled={catsLoading || availableToAdd.length === 0}
              className="shrink-0"
            >
              <Plus className="w-4 h-4 mr-1" />
              {t.tripNew.addCategory}
            </Button>
          </div>

          {catsLoading && (
            <p className="text-xs text-muted-foreground text-center py-4">{t.tripNew.loadingCategories}</p>
          )}
          {!catsLoading && categoryNames.length === 0 && (
            <p className="text-xs text-amber-500 text-center py-4">
              {t.tripNew.noCategoriesAdmin}
            </p>
          )}
          {!catsLoading && categoryNames.length > 0 && blocks.length === 0 && (
            <button
              type="button"
              onClick={addBlock}
              className="w-full flex flex-col items-center justify-center gap-2 py-8 rounded-xl border-2 border-dashed border-border hover:border-primary/40 text-muted-foreground hover:text-primary transition-colors"
            >
              <Plus className="w-6 h-6" />
              <span className="text-sm font-medium">{t.tripNew.addBudgetCategoryCta}</span>
            </button>
          )}

          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
            modifiers={[restrictToVerticalAxis, restrictToWindowEdges]}
          >
            <SortableContext
              items={blocks.map((b) => b.id)}
              strategy={verticalListSortingStrategy}
            >
              <div className="space-y-3">
                {blocks.map((block, idx) => {
                  const catData = masterCats?.find((c) => c.name === block.categoryName);
                  // Bug 4: fallback hardcoded chips for ເງິນແຮ / ສະສາງ categories
                  const isNginHae = NGIN_HAE_KEYWORDS.some(kw => block.categoryName.includes(kw));
                  const descriptionSuggestions =
                    catData?.suggestionsMode === "text"
                      ? (catData?.subItemSuggestions ?? [])
                      : isNginHae
                      ? NGIN_HAE_SUGGESTIONS
                      : [];
                  const isPersonAuto = isPersonAutoCategory(block.categoryName);
                  return (
                  <BudgetCategoryBlock
                    key={block.id}
                    block={block}
                    blockIndex={idx}
                    categoryNames={categoryNames}
                    usedCategories={usedCategories}
                    availableCurrencies={availableCurrencies}
                    descriptionSuggestions={descriptionSuggestions}
                    personAutoMode={isPersonAuto}
                    tripParticipants={isPersonAuto ? participants : undefined}
                    perDiemNote={
                      block.categoryName === PER_DIEM_CATEGORY
                        ? { isOverseas: destType === "international", hasPresident }
                        : undefined
                    }
                    advanceCashNote={isNginHae}
                    isPreTripCategory={
                      block.categoryName === FLIGHT_TICKET_CATEGORY ||
                      block.categoryName === ACCOMMODATION_CATEGORY ||
                      block.categoryName === VISA_CATEGORY
                    }
                    accommodationProps={
                      block.categoryName === ACCOMMODATION_CATEGORY
                        ? {
                            participants,
                            tripDays: computeTripNights(startDate, endDate),
                            isOverseas: destType === "international",
                            destination: selectedDest,
                          }
                        : undefined
                    }
                    onChange={(updated) => updateBlock(idx, updated)}
                    onRemove={() => removeBlock(idx)}
                  />
                  );
                })}
              </div>
            </SortableContext>
          </DndContext>
        </div>

      </form>

      {/* ── Sticky Pre-save Summary Footer ───────────────────────────── */}
      <div className="fixed bottom-16 md:bottom-0 left-0 right-0 z-20 border-t border-border bg-background/95 backdrop-blur-sm shadow-[0_-4px_20px_rgba(0,0,0,0.4)]">
        <div className="max-w-2xl mx-auto px-4 py-3 space-y-2.5">
          {hasBudget && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                {t.tripNew.summaryTitle}
              </p>
              <div className="flex flex-wrap gap-2">
                {Array.from(summary.perCurrency.entries()).map(([currency, total]) => (
                  <span
                    key={currency}
                    className="px-2.5 py-1 rounded-full bg-muted text-xs font-mono font-semibold text-foreground"
                  >
                    {currency} {formatCurrencyDisplay(total)}
                  </span>
                ))}
                {summary.lakTotal > 0 && summary.perCurrency.size > 0 && (
                  <span className="px-2.5 py-1 rounded-full bg-primary/15 border border-primary/30 text-xs font-mono font-semibold text-primary">
                    ≈ ₭ {formatCurrencyDisplay(summary.lakTotal)}
                  </span>
                )}
              </div>
            </div>
          )}

          <Button
            type="submit"
            onClick={handleSubmit}
            className="w-full h-12 text-base font-bold"
            disabled={createMutation.isPending || updateMutation.isPending}
          >
            {editTripId
              ? updateMutation.isPending ? t.tripNew.updating : t.tripNew.saveChanges
              : createMutation.isPending ? t.tripNew.creating : t.tripNew.saveTrip}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ── DateField helpers ─────────────────────────────────────────────────────────

function isoToDdMmYyyy(iso: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return "";
  return `${d}/${m}/${y}`;
}

function ddMmYyyyToIso(text: string): string | null {
  const match = text.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  const d = parseInt(match[1]);
  const m = parseInt(match[2]);
  const y = parseInt(match[3]);
  const probe = new Date(y, m - 1, d);
  if (probe.getFullYear() !== y || probe.getMonth() !== m - 1 || probe.getDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function isoToDate(iso: string): Date | undefined {
  if (!iso) return undefined;
  try {
    const d = parseISO(iso);
    return isNaN(d.getTime()) ? undefined : d;
  } catch {
    return undefined;
  }
}

function DateField({ label, value, onChange, minDate, maxDate }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  minDate?: string;
  maxDate?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState(() => isoToDdMmYyyy(value));

  useEffect(() => {
    if (!open) setRaw(isoToDdMmYyyy(value));
  }, [value, open]);

  const selectedDate = isoToDate(value);
  const minParsed = minDate ? isoToDate(minDate) : undefined;
  const maxParsed = maxDate ? isoToDate(maxDate) : undefined;

  const isViolated =
    !!(minParsed && selectedDate && selectedDate.getTime() < minParsed.getTime()) ||
    !!(maxParsed && selectedDate && selectedDate.getTime() > maxParsed.getTime());

  function handleRawChange(e: React.ChangeEvent<HTMLInputElement>) {
    const digits = e.target.value.replace(/\D/g, "").slice(0, 8);
    let formatted = digits.slice(0, 2);
    if (digits.length > 2) formatted += "/" + digits.slice(2, 4);
    if (digits.length > 4) formatted += "/" + digits.slice(4, 8);
    setRaw(formatted);
    if (formatted.length === 10) {
      const iso = ddMmYyyyToIso(formatted);
      if (iso) onChange(iso);
    }
  }

  function handleRawBlur() {
    const iso = ddMmYyyyToIso(raw);
    if (iso) {
      onChange(iso);
      setRaw(isoToDdMmYyyy(iso));
    } else {
      setRaw(isoToDdMmYyyy(value));
    }
  }

  function handleCalendarSelect(date: Date | undefined) {
    if (!date) return;
    const y = date.getFullYear();
    const m = date.getMonth() + 1;
    const d = date.getDate();
    const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    onChange(iso);
    setRaw(isoToDdMmYyyy(iso));
    setOpen(false);
  }

  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
        {label}
      </Label>
      <Popover open={open} onOpenChange={setOpen}>
        <div className="relative">
          <Input
            value={raw}
            onChange={handleRawChange}
            onBlur={handleRawBlur}
            placeholder="dd/mm/yyyy"
            maxLength={10}
            className={`h-9 pr-9 font-mono text-sm ${isViolated ? "border-destructive focus-visible:ring-destructive/30" : ""}`}
          />
          <PopoverTrigger asChild>
            <button
              type="button"
              tabIndex={-1}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
              aria-label={t.tripNew.pickDate}
            >
              <CalendarIcon className="w-4 h-4" />
            </button>
          </PopoverTrigger>
        </div>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={selectedDate}
            onSelect={handleCalendarSelect}
            defaultMonth={selectedDate ?? new Date()}
            disabled={(day: Date) => {
              const t = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
              if (minParsed) {
                const min = new Date(minParsed.getFullYear(), minParsed.getMonth(), minParsed.getDate()).getTime();
                if (t < min) return true;
              }
              if (maxParsed) {
                const max = new Date(maxParsed.getFullYear(), maxParsed.getMonth(), maxParsed.getDate()).getTime();
                if (t > max) return true;
              }
              return false;
            }}
          />
        </PopoverContent>
      </Popover>
      {isViolated && (
        <p className="text-xs text-destructive font-medium">
          {maxParsed && selectedDate && selectedDate.getTime() > maxParsed.getTime()
            ? t.tripNew.startBeforeEnd
            : t.tripNew.endAfterStart}
        </p>
      )}
    </div>
  );
}
