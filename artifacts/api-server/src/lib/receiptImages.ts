import {
  db,
  dailyExpensesTable,
  attachmentsTable,
} from "@workspace/db";
import { eq, asc, and, isNull } from "drizzle-orm";
import { ObjectStorageService } from "./objectStorage";
import { logger } from "./logger";

/** Max bytes downloaded per receipt image (guards memory on huge uploads). */
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export interface ReceiptImage {
  attachmentId: number;
  expenseId: number;
  expenseDate: string;
  description: string;
  amountPaid: number;
  currency: string;
  amountLak: number;
  extension: "png" | "jpeg";
  bytes: Buffer;
}

export interface SkippedReceipt {
  attachmentId: number;
  expenseId: number;
  description: string;
  reason: string;
}

export interface TripReceiptImages {
  images: ReceiptImage[];
  skipped: SkippedReceipt[];
}

/** Sniff the image container from magic bytes. Only PNG and JPEG are
 * embeddable by both ExcelJS and pdf-lib; anything else is skipped with a
 * note rather than corrupting the export. */
export function sniffImageType(bytes: Buffer): "png" | "jpeg" | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return "jpeg";
  return null;
}

/**
 * Parse pixel dimensions from PNG (IHDR) or JPEG (SOFn marker) bytes so the
 * embedded image keeps its aspect ratio. Returns null when parsing fails; the
 * caller then falls back to a default box.
 */
export function imageDimensions(bytes: Buffer, type: "png" | "jpeg"): { width: number; height: number } | null {
  try {
    if (type === "png") {
      if (bytes.length < 24) return null;
      return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
    }
    // JPEG: walk markers until a SOF0–SOF15 (except DHT/DAC/RST) frame header.
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) { i++; continue; }
      const marker = bytes[i + 1];
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9)) { i += 2; continue; }
      const len = bytes.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7) };
      }
      i += 2 + len;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Load every receipt image attached to a trip's non-deleted expenses from
 * object storage. Non-image attachments (PDF documents, HEIC photos, …),
 * missing objects and download failures are reported in `skipped` instead of
 * failing the whole export, so a single bad attachment can never block a
 * report download.
 */
export async function fetchTripReceiptImages(tripId: number): Promise<TripReceiptImages> {
  const rows = await db
    .select({ att: attachmentsTable, exp: dailyExpensesTable })
    .from(attachmentsTable)
    .innerJoin(dailyExpensesTable, eq(attachmentsTable.expenseId, dailyExpensesTable.id))
    .where(and(eq(dailyExpensesTable.tripId, tripId), isNull(dailyExpensesTable.deletedAt)))
    .orderBy(asc(dailyExpensesTable.expenseDate), asc(dailyExpensesTable.id), asc(attachmentsTable.id));

  const images: ReceiptImage[] = [];
  const skipped: SkippedReceipt[] = [];
  if (rows.length === 0) return { images, skipped };

  const storage = new ObjectStorageService();

  for (const { att, exp } of rows) {
    const base = {
      attachmentId: att.id,
      expenseId: exp.id,
      description: exp.description ?? "",
    };
    try {
      const file = await storage.getObjectEntityFile(att.fileUrl);
      const [meta] = await file.getMetadata();
      const size = Number(meta.size ?? 0);
      if (size > MAX_IMAGE_BYTES) {
        skipped.push({ ...base, reason: "ໄຟລ໌ໃຫຍ່ເກີນໄປ (>10MB)" });
        continue;
      }
      const [bytes] = await file.download();
      const type = sniffImageType(bytes);
      if (!type) {
        skipped.push({ ...base, reason: `ຮູບແບບໄຟລ໌ບໍ່ຮອງຮັບ (${att.fileType || "unknown"})` });
        continue;
      }
      images.push({
        ...base,
        expenseDate: typeof exp.expenseDate === "string" ? exp.expenseDate : String(exp.expenseDate),
        amountPaid: Number(exp.amountPaid) || 0,
        currency: exp.currency,
        amountLak: Number(exp.amountLak) || 0,
        extension: type,
        bytes,
      });
    } catch (err) {
      logger.warn({ err, attachmentId: att.id, expenseId: exp.id }, "Receipt image fetch failed for export");
      skipped.push({ ...base, reason: "ດາວໂຫຼດໄຟລ໌ບໍ່ສຳເລັດ" });
    }
  }

  return { images, skipped };
}
