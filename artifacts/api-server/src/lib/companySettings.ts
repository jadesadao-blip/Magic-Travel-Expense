import { db, companySettingsTable } from "@workspace/db";

export interface CompanyInfo {
  companyName: string;
  companyAddress: string;
  companyPhone: string;
  companyFax: string;
  tripCodePrefix: string;
}

// Official AIDC defaults — used when an admin has not yet set the value in the
// company_settings table. Stored as individual key/value rows.
export const COMPANY_DEFAULTS: CompanyInfo = {
  companyName: "ບໍລິສັດ ເອເຊຍລົງທຶນ, ພັດທະນາ ແລະ ກໍ່ສ້າງ ຈໍາກັດຜູ້ດຽວ",
  companyAddress: "ຕຶກ NNN ຊັ້ນ 5 ບ້ານໂພນສີນວນ ເມືອງສີສັດຕະນາກ ນະຄອນຫຼວງ",
  companyPhone: "021 410 051",
  companyFax: "021 410 050",
  tripCodePrefix: "AIDC",
};

export const COMPANY_SETTING_KEYS = {
  companyName: "company_name",
  companyAddress: "company_address",
  companyPhone: "company_phone",
  companyFax: "company_fax",
  tripCodePrefix: "trip_code_prefix",
} as const;

/**
 * Loads company info from the company_settings key/value table, applying the
 * official AIDC defaults for any key that has not been set.
 */
export async function getCompanyInfo(): Promise<CompanyInfo> {
  const rows = await db.select().from(companySettingsTable);
  const map = new Map(rows.map((r) => [r.settingKey, r.settingValue]));
  const pick = (key: string, fallback: string): string => {
    const v = map.get(key);
    return v != null && v.trim() !== "" ? v : fallback;
  };
  return {
    companyName: pick(COMPANY_SETTING_KEYS.companyName, COMPANY_DEFAULTS.companyName),
    companyAddress: pick(COMPANY_SETTING_KEYS.companyAddress, COMPANY_DEFAULTS.companyAddress),
    companyPhone: pick(COMPANY_SETTING_KEYS.companyPhone, COMPANY_DEFAULTS.companyPhone),
    companyFax: pick(COMPANY_SETTING_KEYS.companyFax, COMPANY_DEFAULTS.companyFax),
    tripCodePrefix: pick(COMPANY_SETTING_KEYS.tripCodePrefix, COMPANY_DEFAULTS.tripCodePrefix),
  };
}
