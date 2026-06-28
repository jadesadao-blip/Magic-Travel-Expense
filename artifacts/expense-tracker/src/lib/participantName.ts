import { strings, type Locale } from "@/i18n";

export interface ParticipantNameParts {
  userName: string;
  gender?: string | null;
  nickName?: string | null;
}

/** Gender title prefix (e.g. "ທ້າວ"/"ນາງ" or "Mr."/"Ms.") for a given gender, or "" when unknown. */
export function genderTitle(gender?: string | null, locale: Locale = "lo"): string {
  if (gender === "MALE") return strings[locale].libParticipant.male;
  if (gender === "FEMALE") return strings[locale].libParticipant.female;
  return "";
}

/**
 * Compose a participant's display label with the gender title prefix and the
 * nickname suffix around their full name.
 * e.g. { userName: "Somchai", gender: "MALE", nickName: "Chai" } -> "ທ້າວ Somchai (Chai)"
 */
export function formatParticipantName(p: ParticipantNameParts, locale: Locale = "lo"): string {
  const title = genderTitle(p.gender, locale);
  const nick = p.nickName && p.nickName.trim() !== "" ? ` (${p.nickName})` : "";
  return `${title ? `${title} ` : ""}${p.userName}${nick}`;
}
