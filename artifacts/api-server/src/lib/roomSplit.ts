export type SplitDetail = {
  userId: number | null;
  userName: string;
  allocatedRate: number;
  allocatedAmountLak: number;
};

type Occupant = { userId?: number | null; userName: string };
type Participant = { userId: number | null; userName: string; role: string; accommodationRate: number; levelNumber?: number | null };

export function calculateSplit(
  totalAmountLak: number,
  occupants: Occupant[],
  splitMethod: string,
  tripParticipants: Participant[],
  customSplitDetails?: SplitDetail[] | null,
): SplitDetail[] {
  if (!occupants || occupants.length === 0) return [];

  if (splitMethod === "CUSTOM" && customSplitDetails && customSplitDetails.length > 0) {
    return validateCustomSplit(totalAmountLak, occupants, customSplitDetails);
  }

  if (splitMethod === "EQUAL") {
    return splitEqual(totalAmountLak, occupants);
  }

  return splitProportional(totalAmountLak, occupants, tripParticipants);
}

export class InvalidCustomSplitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidCustomSplitError";
  }
}

/**
 * A CUSTOM split payload comes straight from the client, so it must be
 * reconciled against the occupant list and the expense total before it is
 * persisted verbatim:
 *  - every detail row must map 1:1 onto a selected occupant (by userId when
 *    present, otherwise by userName), and
 *  - the allocated amounts must sum to the expense total (small rounding
 *    tolerance since per-person amounts are rounded to 2 decimals).
 */
function validateCustomSplit(
  totalAmountLak: number,
  occupants: Occupant[],
  details: SplitDetail[],
): SplitDetail[] {
  if (details.length !== occupants.length) {
    throw new InvalidCustomSplitError(
      `custom split has ${details.length} rows for ${occupants.length} occupants`,
    );
  }
  const remaining = [...details];
  for (const occ of occupants) {
    const idx = remaining.findIndex((d) =>
      occ.userId != null && d.userId != null
        ? d.userId === occ.userId
        : d.userId == null && occ.userId == null && d.userName === occ.userName,
    );
    if (idx === -1) {
      throw new InvalidCustomSplitError(
        `custom split is missing a row for occupant "${occ.userName}"`,
      );
    }
    remaining.splice(idx, 1);
  }
  for (const d of details) {
    if (!Number.isFinite(d.allocatedAmountLak) || d.allocatedAmountLak < 0) {
      throw new InvalidCustomSplitError(
        `custom split has an invalid amount for "${d.userName}"`,
      );
    }
  }
  const sum = details.reduce((acc, d) => acc + d.allocatedAmountLak, 0);
  const tolerance = Math.max(1, occupants.length * 0.01);
  if (Math.abs(sum - totalAmountLak) > tolerance) {
    throw new InvalidCustomSplitError(
      `custom split total ${sum} does not match expense amount ${totalAmountLak}`,
    );
  }
  return details;
}

function splitEqual(totalAmountLak: number, occupants: Occupant[]): SplitDetail[] {
  const n = occupants.length;
  const rate = 1 / n;
  const baseAmount = Math.floor((totalAmountLak * rate) * 100) / 100;
  const remainder = totalAmountLak - baseAmount * n;

  return occupants.map((occ, i) => ({
    userId: occ.userId ?? null,
    userName: occ.userName,
    allocatedRate: rate,
    allocatedAmountLak: i === 0 ? Math.round((baseAmount + remainder) * 100) / 100 : baseAmount,
  }));
}

function splitProportional(
  totalAmountLak: number,
  occupants: Occupant[],
  tripParticipants: Participant[],
): SplitDetail[] {
  const participantMap = new Map<number, number>();
  for (const p of tripParticipants) {
    if (p.userId != null) participantMap.set(p.userId, p.accommodationRate);
  }

  const rates: number[] = occupants.map((occ) => {
    if (occ.userId == null) return 0;
    return participantMap.get(occ.userId) ?? 0;
  });

  const anyZeroOrMissing = rates.some((r) => r <= 0);
  if (anyZeroOrMissing) {
    return splitEqual(totalAmountLak, occupants);
  }

  const totalRate = rates.reduce((s, r) => s + r, 0);
  const proportions = rates.map((r) => r / totalRate);

  const amounts = proportions.map((p) => Math.floor(totalAmountLak * p * 100) / 100);
  const distributed = amounts.reduce((s, a) => s + a, 0);
  const remainder = Math.round((totalAmountLak - distributed) * 100) / 100;

  return occupants.map((occ, i) => ({
    userId: occ.userId ?? null,
    userName: occ.userName,
    allocatedRate: proportions[i],
    allocatedAmountLak: i === 0 ? Math.round((amounts[i] + remainder) * 100) / 100 : amounts[i],
  }));
}
