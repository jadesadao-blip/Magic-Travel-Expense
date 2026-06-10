import { db, notificationsTable } from "@workspace/db";

export async function createNotification(
  userId: number,
  tripId: number | null,
  type: string,
  title: string,
  message: string,
): Promise<void> {
  await db.insert(notificationsTable).values({
    userId,
    tripId,
    type,
    title,
    message,
  });
}
