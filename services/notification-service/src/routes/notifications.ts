import { Router, Request, Response } from "express";
import { db } from "../index";
import { logger } from "../logger";

const router = Router();

// ─── Get notifications for a user ───
router.get("/", async (req: Request, res: Response) => {
  try {
    const userId = req.query.userId as string;
    const candidateId = req.query.candidateId as string;
    const unreadOnly = req.query.unreadOnly === "true";
    const page = parseInt(req.query.page as string || "1", 10);
    const limit = parseInt(req.query.limit as string || "20", 10);

    if (!userId && !candidateId) {
      return res.status(400).json({ error: "userId or candidateId required" });
    }

    const conditions: string[] = [];
    const params: any[] = [];
    let idx = 1;

    if (userId) {
      conditions.push(`user_id = $${idx++}`);
      params.push(userId);
    } else {
      conditions.push(`candidate_id = $${idx++}`);
      params.push(candidateId);
    }

    if (unreadOnly) {
      conditions.push(`read_status = FALSE`);
    }

    const where = conditions.join(" AND ");
    const offset = (page - 1) * limit;

    const { rows } = await db.query(`
      SELECT * FROM notifications
      WHERE ${where}
      ORDER BY created_at DESC
      LIMIT $${idx++} OFFSET $${idx++}
    `, [...params, limit, offset]);

    const { rows: countRows } = await db.query(
      `SELECT COUNT(*) FROM notifications WHERE ${where}`, params
    );

    const { rows: unreadRows } = await db.query(
      `SELECT COUNT(*) FROM notifications WHERE ${conditions[0]} AND read_status = FALSE`,
      [params[0]]
    );

    res.json({
      notifications: rows,
      total: parseInt(countRows[0].count, 10),
      unread: parseInt(unreadRows[0].count, 10),
      page,
      limit,
    });
  } catch (err) {
    logger.error("Get notifications error", err);
    res.status(500).json({ error: "Failed to get notifications" });
  }
});

// ─── Mark notification as read ───
router.patch("/:id/read", async (req: Request, res: Response) => {
  try {
    const { rows: [notif] } = await db.query(`
      UPDATE notifications SET read_status = TRUE WHERE id = $1 RETURNING *
    `, [req.params.id]);

    if (!notif) return res.status(404).json({ error: "Notification not found" });
    res.json(notif);
  } catch (err) {
    logger.error("Mark read error", err);
    res.status(500).json({ error: "Failed to mark notification" });
  }
});

// ─── Mark all as read ───
router.patch("/read-all", async (req: Request, res: Response) => {
  try {
    const userId = req.query.userId as string;
    if (!userId) return res.status(400).json({ error: "userId required" });

    await db.query(`
      UPDATE notifications SET read_status = TRUE
      WHERE user_id = $1 AND read_status = FALSE
    `, [userId]);

    res.json({ message: "All notifications marked as read" });
  } catch (err) {
    logger.error("Mark all read error", err);
    res.status(500).json({ error: "Failed to mark notifications" });
  }
});

export { router as notificationRouter };
