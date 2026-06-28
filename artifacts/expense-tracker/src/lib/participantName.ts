// Lao gender titles used across the app (matches the admin users directory).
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
