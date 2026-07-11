import * as XLSX from "xlsx";
import { ai } from "@workspace/integrations-gemini-ai";
import { ObjectStorageService } from "./objectStorage";

const objectStorage = new ObjectStorageService();

async function downloadObjectBuffer(
  objectPath: string,
): Promise<{ buffer: Buffer; contentType: string }> {
  let file;
  try {
    file = await objectStorage.getObjectEntityFile(objectPath);
  } catch (err) {
    const storageErr = new Error("Object storage unavailable");
    (storageErr as NodeJS.ErrnoException).cause = err;
    throw storageErr;
  }
  const [metadata] = await file.getMetadata();
  const [buffer] = await file.download();
  return {
    buffer,
    contentType: (metadata.contentType as string) || "application/octet-stream",
  };
}

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/```$/, "");
  const candidate = fenced.trim();
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start !== -1 && end !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    const aStart = candidate.indexOf("[");
    const aEnd = candidate.lastIndexOf("]");
    if (aStart !== -1 && aEnd !== -1 && aEnd > aStart) {
      return JSON.parse(candidate.slice(aStart, aEnd + 1));
    }
    throw new Error("Could not parse JSON from model response");
  }
}

export type ReceiptScan = {
  amount: number | null;
  date: string | null;
  currency: string | null;
  merchant: string | null;
  suggestedType: string | null;
  description: string | null;
};

/**
 * Stable expense-type keys the scanner may suggest. Must stay in sync with the
 * external expense-type catalogs on web/mobile ("drinks" is merged into
 * "food", so it is intentionally absent).
 */
const SUGGESTED_TYPE_KEYS = new Set([
  "transport",
  "food",
  "accommodation",
  "admission",
  "shopping",
  "souvenirs",
  "other",
]);

export async function scanReceipt(objectPath: string): Promise<ReceiptScan> {
  const { buffer, contentType } = await downloadObjectBuffer(objectPath);
  const isPdf = contentType.toLowerCase().includes("pdf");
  const mimeType = isPdf
    ? "application/pdf"
    : contentType.startsWith("image/")
      ? contentType
      : "image/jpeg";

  const prompt = `You are an OCR assistant for travel expense receipts. Your PRIMARY goal is to find the GRAND TOTAL amount paid.

FOCUS ON: The grand total / total amount / amount due / ຍອດລວມ / ເງິນທັງໝົດ — typically the largest bolded number near the bottom of the receipt.
IGNORE completely for the amount: store name, merchant address, individual line items, sub-totals, VAT breakdown, service charges, tips, discounts, tax lines. Do not let VAT or tax numbers confuse the total.

Extract:
- amount: the GRAND TOTAL as a plain number only (no commas, no dots as thousand separators, no currency symbols). If you see a tax-inclusive total, prefer that. Return null if no clear total is found.
- date: the receipt date in strict YYYY-MM-DD format. Null if not found.
- currency: 3-letter ISO code inferred from symbols or text (₭/ກີບ=LAK, ฿=THB, $=USD, ¥/元=CNY, ₫=VND). Null if unclear.
- merchant: the store or merchant name. Null if not found.
- suggestedType: classify the expense into EXACTLY ONE of these keys: "transport" (taxi, bus, fuel, parking, tolls, flights), "food" (restaurants, cafes, meals, drinks, groceries), "accommodation" (hotels, guesthouses), "admission" (tickets, entrance fees, attractions), "shopping" (general goods, clothes, electronics), "souvenirs" (gifts, local specialties), "other" (anything else). Null if the receipt content is unclear.
- description: a short one-line summary of what was purchased, in the receipt's own language when readable (e.g. "ອາຫານທ່ຽງ 3 ຄົນ", "Taxi from airport"). Max ~60 characters. Null if nothing meaningful can be said.

Respond ONLY with valid JSON — no markdown, no explanation:
{"amount": number|null, "date": "YYYY-MM-DD"|null, "currency": string|null, "merchant": string|null, "suggestedType": string|null, "description": string|null}`;

  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: [
      {
        role: "user",
        parts: [
          { text: prompt },
          { inlineData: { mimeType, data: buffer.toString("base64") } },
        ],
      },
    ],
    config: { responseMimeType: "application/json", maxOutputTokens: 8192 },
  });

  const parsed = extractJson(response.text ?? "{}") as Record<string, unknown>;
  const amount =
    typeof parsed.amount === "number"
      ? parsed.amount
      : parsed.amount != null && !Number.isNaN(Number(parsed.amount))
        ? Number(parsed.amount)
        : null;
  const suggestedTypeRaw =
    typeof parsed.suggestedType === "string"
      ? parsed.suggestedType.trim().toLowerCase()
      : null;
  return {
    amount,
    date: typeof parsed.date === "string" ? parsed.date : null,
    currency: typeof parsed.currency === "string" ? parsed.currency : null,
    merchant: typeof parsed.merchant === "string" ? parsed.merchant : null,
    suggestedType:
      suggestedTypeRaw !== null && SUGGESTED_TYPE_KEYS.has(suggestedTypeRaw)
        ? // Normalize any stray legacy suggestion to the merged category
          suggestedTypeRaw
        : suggestedTypeRaw === "drinks"
          ? "food"
          : null,
    description:
      typeof parsed.description === "string" && parsed.description.trim() !== ""
        ? parsed.description.trim().slice(0, 120)
        : null,
  };
}

export type ParsedPlan = {
  suggestedName: string | null;
  baseCurrency: string | null;
  categories: { categoryName: string; allocatedAmount: number }[];
};

const PLAN_PROMPT = `You analyze a company travel budget plan. Extract the budget categories ("pockets") and their allocated amounts.
Return ONLY JSON: {"suggestedName": string|null, "baseCurrency": string|null, "categories": [{"categoryName": string, "allocatedAmount": number}]}.
Rules:
- categoryName should be the Lao or original label of each budget line (e.g. ຄ່າທີ່ພັກ, ຄ່າເດີນທາງ, ຄ່າອາຫານ).
- allocatedAmount is a plain number with no separators or currency symbols.
- Ignore total/sum rows. Only include real budget line items.
- baseCurrency is a 3-letter ISO code if determinable, else null.`;

function normalizeCategories(raw: unknown): {
  categoryName: string;
  allocatedAmount: number;
}[] {
  if (!Array.isArray(raw)) return [];
  const out: { categoryName: string; allocatedAmount: number }[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const name =
      typeof rec.categoryName === "string" ? rec.categoryName.trim() : "";
    if (!name) continue;
    const amount =
      typeof rec.allocatedAmount === "number"
        ? rec.allocatedAmount
        : Number(rec.allocatedAmount);
    out.push({
      categoryName: name,
      allocatedAmount: Number.isFinite(amount) ? amount : 0,
    });
  }
  return out;
}

export async function parsePlan(
  objectPath: string,
  fileType: string,
): Promise<ParsedPlan> {
  const { buffer, contentType } = await downloadObjectBuffer(objectPath);
  const isExcel =
    fileType.toLowerCase().includes("excel") ||
    fileType.toLowerCase().includes("xls") ||
    fileType.toLowerCase().includes("sheet") ||
    contentType.includes("spreadsheet") ||
    contentType.includes("excel");

  let response;
  if (isExcel) {
    const workbook = XLSX.read(buffer, { type: "buffer" });
    const textParts: string[] = [];
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      textParts.push(`# Sheet: ${sheetName}\n${XLSX.utils.sheet_to_csv(sheet)}`);
    }
    const sheetText = textParts.join("\n\n").slice(0, 100000);
    response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          role: "user",
          parts: [
            { text: `${PLAN_PROMPT}\n\nSpreadsheet content (CSV):\n${sheetText}` },
          ],
        },
      ],
      config: { responseMimeType: "application/json", maxOutputTokens: 8192 },
    });
  } else {
    response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          role: "user",
          parts: [
            { text: PLAN_PROMPT },
            {
              inlineData: {
                mimeType: "application/pdf",
                data: buffer.toString("base64"),
              },
            },
          ],
        },
      ],
      config: { responseMimeType: "application/json", maxOutputTokens: 8192 },
    });
  }

  const parsed = extractJson(response.text ?? "{}") as Record<string, unknown>;
  return {
    suggestedName:
      typeof parsed.suggestedName === "string" ? parsed.suggestedName : null,
    baseCurrency:
      typeof parsed.baseCurrency === "string" ? parsed.baseCurrency : null,
    categories: normalizeCategories(parsed.categories),
  };
}
