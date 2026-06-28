import { eq, and, sql } from "drizzle-orm";
import { db, companySettingsTable, tripCodeSequencesTable } from "@workspace/db";
import { getCountryCode } from "../constants/destinations";

export async function generateTripCode(
  destination: string,
  startDate: Date,
): Promise<string> {
  // getCountryCode returns null for domestic / unrecognised destinations; trip
  // codes always need a concrete segment, so default to "LA" (Laos, domestic).
  const countryCode = getCountryCode(destination) ?? "LA";
  const yearCode = String(startDate.getFullYear()).slice(-2);

  const prefixSetting = await db.query.companySettingsTable.findFirst({
    where: eq(companySettingsTable.settingKey, "trip_code_prefix"),
  });
  const prefix = prefixSetting?.settingValue ?? "AIDC";

  return await db.transaction(async (tx) => {
    await tx.execute(sql`
      INSERT INTO trip_code_sequences (country_code, year_code, last_seq)
      VALUES (${countryCode}, ${yearCode}, 1)
      ON CONFLICT (country_code, year_code)
      DO UPDATE SET last_seq = trip_code_sequences.last_seq + 1
    `);

    const result = await tx.query.tripCodeSequencesTable.findFirst({
      where: and(
        eq(tripCodeSequencesTable.countryCode, countryCode),
        eq(tripCodeSequencesTable.yearCode, yearCode),
      ),
    });

    const seq = result!.lastSeq;
    const seqStr = String(seq).padStart(3, "0");
    return `${prefix}-${countryCode}-${yearCode}-${seqStr}`;
  });
}
