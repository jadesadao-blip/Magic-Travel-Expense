import { Router, type IRouter } from "express";
import { db, tripTemplatesTable } from "@workspace/db";
import { ListTemplatesResponse } from "@workspace/api-zod";
import { requireAuth } from "../lib/auth";

const router: IRouter = Router();

router.get("/templates", requireAuth, async (_req, res): Promise<void> => {
  const templates = await db
    .select()
    .from(tripTemplatesTable)
    .orderBy(tripTemplatesTable.id);

  res.json(
    ListTemplatesResponse.parse(
      templates.map((t) => ({
        id: String(t.id),
        name: t.name,
        description: t.description,
        baseCurrency: t.baseCurrency,
        categories: t.categories ?? [],
      })),
    ),
  );
});

export default router;
