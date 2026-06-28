// Lao gender titles used across the app (mirrors the web helper).
const GENDER_TITLE: Record<string, string> = {
  MALE: "ທ້າວ",
  FEMALE: "ນາງ",
};

export interface ParticipantNameParts {
  userName: string;
  gender?: string | null;
  nickName?: string | null;
}

/** Gender title prefix (e.g. "ທ້າວ"/"ນາງ") for a given gender, or "" when unknown. */
export function genderTitle(gender?: string | null): string {
  return (gender && GENDER_TITLE[gender]) || "";
}

/**
 * Compose a participant's display label with the gender title prefix and the
 * nickname suffix around their full name.
 * e.g. { userName: "Somchai", gender: "MALE", nickName: "Chai" } -> "ທ້າວ Somchai (Chai)"
 */
export function formatParticipantName(p: ParticipantNameParts): string {
  const title = genderTitle(p.gender);
  const nick = p.nickName && p.nickName.trim() !== "" ? ` (${p.nickName})` : "";
  return `${title ? `${title} ` : ""}${p.userName}${nick}`;
}

export interface RecorderParticipant {
  userId?: number | null;
  userName: string;
  gender?: string | null;
  nickName?: string | null;
}

/**
 * Format an expense's recorder with the gender title + nickname directory
 * format. The recorder's gender/nickName are not on the expense payload, so we
 * look them up among the trip participants by userId (falling back to a name
 * match). Returns null when there is no recorder, and degrades to the plain
 * name when no participant metadata is found.
 */
export function formatRecordedBy(
  recordedByName: string | null | undefined,
  recordedByUserId: number | null | undefined,
  participants?: RecorderParticipant[]
): string | null {
  if (!recordedByName) return null;
  const match =
    (recordedByUserId != null
      ? participants?.find((p) => p.userId === recordedByUserId)
      : undefined) ?? participants?.find((p) => p.userName === recordedByName);
  return formatParticipantName({
    userName: recordedByName,
    gender: match?.gender,
    nickName: match?.nickName,
  });
}
