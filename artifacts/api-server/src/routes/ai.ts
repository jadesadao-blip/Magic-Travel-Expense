import { Router, type IRouter, type Request, type Response } from "express";
import { ScanReceiptBody, ParsePlanBody } from "@workspace/api-zod";
import { requireAuth } from "../lib/auth";
import { scanReceipt, parsePlan } from "../lib/ai";
import { parseUploadOwnerId } from "../lib/objectStorage";
import { aiGlobalLimiter, aiScanLimiter, aiParseLimiter } from "../lib/rateLimiters";

const router: IRouter = Router();

/**
 * The AI scan/parse routes read raw object contents by `objectPath`. These
 * objects are freshly uploaded and not yet linked to any expense/trip, so the
 * storage attachment ACL cannot apply. Instead we require that the path is an
 * owner-scoped upload (`/objects/uploads/<ownerId>/...`) belonging to the
 * caller, preventing any authenticated user from extracting another user's
 * private file through the AI response. Returns true if access is allowed.
 */
function authorizeUploadAccess(
  req: Request,
  res: Response,
  objectPath: string,
): boolean {
  const ownerId = parseUploadOwnerId(objectPath);
  if (ownerId === null || ownerId !== req.appUser!.id) {
    res.status(403).json({ error: "Forbidden" });
    return false;
  }
  return true;
}

router.post(
  "/ai/scan-receipt",
  requireAuth,
  aiGlobalLimiter,
  aiScanLimiter,
  async (req, res): Promise<void> => {
    const parsed = ScanReceiptBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    if (!authorizeUploadAccess(req, res, parsed.data.objectPath)) return;
    try {
      const result = await scanReceipt(parsed.data.objectPath);
      res.json(result);
    } catch (error) {
      req.log.error({ err: error }, "Receipt scan failed");
      res.status(500).json({ error: "ບໍ່ສາມາດອ່ານໃບບິນໄດ້" });
    }
  },
);

router.post("/ai/parse-plan", requireAuth, aiGlobalLimiter, aiParseLimiter, async (req, res): Promise<void> => {
  const parsed = ParsePlanBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!authorizeUploadAccess(req, res, parsed.data.objectPath)) return;
  try {
    const result = await parsePlan(parsed.data.objectPath, parsed.data.fileType);
    res.json(result);
  } catch (error) {
    req.log.error({ err: error }, "Plan parse failed");
    res.status(500).json({ error: "ບໍ່ສາມາດອ່ານໄຟລ໌ແຜນໄດ້" });
  }
});

export default router;
