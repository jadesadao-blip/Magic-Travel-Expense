import { Router, type IRouter } from "express";
import { ScanReceiptBody, ParsePlanBody } from "@workspace/api-zod";
import { requireAuth } from "../lib/auth";
import { scanReceipt, parsePlan } from "../lib/ai";

const router: IRouter = Router();

router.post(
  "/ai/scan-receipt",
  requireAuth,
  async (req, res): Promise<void> => {
    const parsed = ScanReceiptBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    try {
      const result = await scanReceipt(parsed.data.objectPath);
      res.json(result);
    } catch (error) {
      req.log.error({ err: error }, "Receipt scan failed");
      res.status(500).json({ error: "ບໍ່ສາມາດອ່ານໃບບິນໄດ້" });
    }
  },
);

router.post("/ai/parse-plan", requireAuth, async (req, res): Promise<void> => {
  const parsed = ParsePlanBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const result = await parsePlan(parsed.data.objectPath, parsed.data.fileType);
    res.json(result);
  } catch (error) {
    req.log.error({ err: error }, "Plan parse failed");
    res.status(500).json({ error: "ບໍ່ສາມາດອ່ານໄຟລ໌ແຜນໄດ້" });
  }
});

export default router;
