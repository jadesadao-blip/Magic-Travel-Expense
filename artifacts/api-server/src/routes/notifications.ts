import { Router, type IRouter } from "express";
import { eq, and, desc, sql } from "drizzle-orm";
import { db, notificationsTable } from "@workspace/db";
import { requireAuth } from "../lib/auth";

const router: IRouter = Router();

function queryStr(val: unknown): string | undefined {
  if (val === undefined || val === null) return undefined;
  if (Array.isArray(val)) return String(val[0]);
  return String(val);
}

router.get("/notifications", requireAuth, async (req, res): Promise<void> => {
  const user = req.appUser!;

  const rawIsRead = queryStr(req.query.is_read);
  const is_read =
    rawIsRead === "false" ? false : rawIsRead === "true" ? true : undefined;

  const rawLimit = queryStr(req.query.limit);
  const limit =
    rawLimit !== undefined
      ? Math.min(Math.max(parseInt(rawLimit, 10) || 20, 1), 100)
      : 20;

  const rawPage = queryStr(req.query.page);
  const page = Math.max(parseInt(rawPage ?? "1", 10) || 1, 1);
  const offset = (page - 1) * limit;

  const conditions = [eq(notificationsTable.userId, user.id)];
  if (is_read !== undefined) {
    conditions.push(eq(notificationsTable.isRead, is_read));
  }
  const where = and(...conditions);

  const [rows, countRows, unreadRows] = await Promise.all([
    db
      .select()
      .from(notificationsTable)
      .where(where)
      .orderBy(desc(notificationsTable.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ count: sql<string>`count(*)` })
      .from(notificationsTable)
      .where(where),
    db
      .select({ count: sql<string>`count(*)` })
      .from(notificationsTable)
      .where(
        and(
          eq(notificationsTable.userId, user.id),
          eq(notificationsTable.isRead, false),
        ),
      ),
  ]);

  const total = parseInt(countRows[0]?.count ?? "0", 10);
  const unreadCount = parseInt(unreadRows[0]?.count ?? "0", 10);

  res.json({
    notifications: rows,
    unreadCount,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  });
});

router.patch(
  "/notifications/:id/read",
  requireAuth,
  async (req, res): Promise<void> => {
    const id = parseInt(String(req.params.id), 10);
    if (!id || isNaN(id)) {
      res.status(400).json({ error: "Invalid notification id" });
      return;
    }
    const user = req.appUser!;
    const [existing] = await db
      .select()
      .from(notificationsTable)
      .where(eq(notificationsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Notification not found" });
      return;
    }
    if (existing.userId !== user.id) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const [updated] = await db
      .update(notificationsTable)
      .set({ isRead: true })
      .where(eq(notificationsTable.id, id))
      .returning();
    res.json(updated);
  },
);

router.patch(
  "/notifications/read-all",
  requireAuth,
  async (req, res): Promise<void> => {
    const user = req.appUser!;
    await db
      .update(notificationsTable)
      .set({ isRead: true })
      .where(
        and(
          eq(notificationsTable.userId, user.id),
          eq(notificationsTable.isRead, false),
        ),
      );
    res.json({ success: true });
  },
);

export default router;
