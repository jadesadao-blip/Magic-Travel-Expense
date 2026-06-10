import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, tripTemplatesTable, type User } from "@workspace/db";
import {
  ListTemplatesResponse,
  GetTemplateParams,
  GetTemplateResponse,
  CreateTemplateBody,
  CreateTemplateResponse,
  UpdateTemplateParams,
  UpdateTemplateBody,
  UpdateTemplateResponse,
  DeleteTemplateParams,
} from "@workspace/api-zod";
import { requireAuth } from "../lib/auth";

const router: IRouter = Router();

function isAdmin(user: User): boolean {
  return user.role === "ADMIN" || user.role === "SUPER_ADMIN";
}

function serializeTemplate(t: typeof tripTemplatesTable.$inferSelect) {
  return {
    id: String(t.id),
    name: t.name,
    description: t.description,
    baseCurrency: t.baseCurrency,
    categories: (t.categories ?? []) as { categoryName: string; allocatedAmount: number }[],
  };
}

router.get("/trip-templates", requireAuth, async (_req, res): Promise<void> => {
  const templates = await db
    .select()
    .from(tripTemplatesTable)
    .orderBy(tripTemplatesTable.id);

  res.json(ListTemplatesResponse.parse(templates.map(serializeTemplate)));
});

router.get("/trip-templates/:id", requireAuth, async (req, res): Promise<void> => {
  const params = GetTemplateParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [template] = await db
    .select()
    .from(tripTemplatesTable)
    .where(eq(tripTemplatesTable.id, params.data.id));

  if (!template) {
    res.status(404).json({ error: "Template not found" });
    return;
  }

  res.json(GetTemplateResponse.parse(serializeTemplate(template)));
});

router.post("/trip-templates", requireAuth, async (req, res): Promise<void> => {
  const user = req.appUser!;
  if (!isAdmin(user)) {
    res.status(403).json({ error: "Forbidden: ADMIN or SUPER_ADMIN required" });
    return;
  }

  const parsed = CreateTemplateBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { name, description, baseCurrency, categories } = parsed.data;

  if (categories.some((c) => !(c.allocatedAmount > 0))) {
    res.status(400).json({ error: "Each category must have an allocatedAmount greater than 0" });
    return;
  }

  const [created] = await db
    .insert(tripTemplatesTable)
    .values({
      name,
      description: description ?? null,
      baseCurrency: baseCurrency ?? "LAK",
      categories,
    })
    .returning();

  res.status(201).json(CreateTemplateResponse.parse(serializeTemplate(created)));
});

router.patch("/trip-templates/:id", requireAuth, async (req, res): Promise<void> => {
  const user = req.appUser!;
  if (!isAdmin(user)) {
    res.status(403).json({ error: "Forbidden: ADMIN or SUPER_ADMIN required" });
    return;
  }

  const params = UpdateTemplateParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const parsed = UpdateTemplateBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [existing] = await db
    .select()
    .from(tripTemplatesTable)
    .where(eq(tripTemplatesTable.id, params.data.id));

  if (!existing) {
    res.status(404).json({ error: "Template not found" });
    return;
  }

  const { name, description, baseCurrency, categories } = parsed.data;

  if (categories !== undefined && categories.some((c) => !(c.allocatedAmount > 0))) {
    res.status(400).json({ error: "Each category must have an allocatedAmount greater than 0" });
    return;
  }

  const updateValues: Partial<typeof tripTemplatesTable.$inferInsert> = {};
  if (name !== undefined) updateValues.name = name;
  if (description !== undefined) updateValues.description = description ?? null;
  if (baseCurrency !== undefined) updateValues.baseCurrency = baseCurrency;
  if (categories !== undefined) updateValues.categories = categories;

  if (Object.keys(updateValues).length === 0) {
    res.status(400).json({ error: "No fields to update" });
    return;
  }

  const [updated] = await db
    .update(tripTemplatesTable)
    .set(updateValues)
    .where(eq(tripTemplatesTable.id, params.data.id))
    .returning();

  res.json(UpdateTemplateResponse.parse(serializeTemplate(updated)));
});

router.delete("/trip-templates/:id", requireAuth, async (req, res): Promise<void> => {
  const user = req.appUser!;
  if (!isAdmin(user)) {
    res.status(403).json({ error: "Forbidden: ADMIN or SUPER_ADMIN required" });
    return;
  }

  const params = DeleteTemplateParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [existing] = await db
    .select()
    .from(tripTemplatesTable)
    .where(eq(tripTemplatesTable.id, params.data.id));

  if (!existing) {
    res.status(404).json({ error: "Template not found" });
    return;
  }

  await db
    .delete(tripTemplatesTable)
    .where(eq(tripTemplatesTable.id, params.data.id));

  res.sendStatus(204);
});

export default router;
