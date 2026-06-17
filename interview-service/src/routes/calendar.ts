import { Router, Request, Response } from "express";
import { db } from "../index";
import { logger } from "../logger";

const router = Router();

// ─── Get availability for a user ───
router.get("/:userId", async (req: Request, res: Response) => {
  try {
    const { rows } = await db.query(`
      SELECT * FROM interviewer_availability
      WHERE user_id = $1
      ORDER BY COALESCE(day_of_week, 7), start_time
    `, [req.params.userId]);

    res.json(rows);
  } catch (err) {
    logger.error("Get availability error", err);
    res.status(500).json({ error: "Failed to get availability" });
  }
});

// ─── Set recurring availability ───
router.post("/", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const { slots } = req.body;

    if (!Array.isArray(slots) || slots.length === 0) {
      return res.status(400).json({ error: "slots array required" });
    }

    const client = await db.connect();
    try {
      await client.query("BEGIN");

      // Clear existing recurring slots for this user
      await client.query(
        `DELETE FROM interviewer_availability WHERE user_id = $1 AND is_recurring = TRUE`,
        [user?.userId]
      );

      const inserted = [];
      for (const slot of slots) {
        const { rows: [row] } = await client.query(`
          INSERT INTO interviewer_availability
            (user_id, day_of_week, start_time, end_time, timezone, is_recurring)
          VALUES ($1, $2, $3, $4, $5, TRUE)
          RETURNING *
        `, [user?.userId, slot.dayOfWeek, slot.startTime, slot.endTime, slot.timezone || "UTC"]);
        inserted.push(row);
      }

      await client.query("COMMIT");
      res.status(201).json(inserted);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    logger.error("Set availability error", err);
    res.status(500).json({ error: "Failed to set availability" });
  }
});

// ─── Add date-specific availability override ───
router.post("/override", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const { specificDate, startTime, endTime, timezone } = req.body;

    if (!specificDate || !startTime || !endTime) {
      return res.status(400).json({ error: "specificDate, startTime, endTime required" });
    }

    const { rows: [row] } = await db.query(`
      INSERT INTO interviewer_availability
        (user_id, specific_date, start_time, end_time, timezone, is_recurring)
      VALUES ($1, $2, $3, $4, $5, FALSE)
      RETURNING *
    `, [user?.userId, specificDate, startTime, endTime, timezone || "UTC"]);

    res.status(201).json(row);
  } catch (err) {
    logger.error("Add override error", err);
    res.status(500).json({ error: "Failed to add override" });
  }
});

// ─── Delete availability slot ───
router.delete("/:slotId", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const { rows: [row] } = await db.query(
      `DELETE FROM interviewer_availability WHERE id = $1 AND user_id = $2 RETURNING *`,
      [req.params.slotId, user?.userId]
    );

    if (!row) return res.status(404).json({ error: "Slot not found" });
    res.json({ message: "Deleted" });
  } catch (err) {
    logger.error("Delete availability error", err);
    res.status(500).json({ error: "Failed to delete slot" });
  }
});

// ─── Find available interviewers for a time slot ───
router.get("/check/slot", async (req: Request, res: Response) => {
  try {
    const { date, startTime, endTime, companyId } = req.query;
    const user = (req as any).user;

    if (!date || !startTime) {
      return res.status(400).json({ error: "date and startTime required" });
    }

    const d = new Date(date as string);
    const dayOfWeek = d.getDay();
    const effectiveCompany = companyId || user?.companyId;

    const params: any[] = [dayOfWeek, startTime, endTime || startTime, date];
    let companyFilter = "";
    if (effectiveCompany) {
      companyFilter = `AND u.company_id = $5`;
      params.push(effectiveCompany);
    }

    const { rows } = await db.query(`
      SELECT DISTINCT u.id, u.first_name || ' ' || u.last_name AS name, u.email
      FROM interviewer_availability a
      JOIN users u ON u.id = a.user_id
      WHERE u.status = 'active' ${companyFilter}
        AND (
          (a.is_recurring = TRUE AND a.day_of_week = $1 AND a.start_time <= $2::TIME AND a.end_time >= $3::TIME)
          OR
          (a.is_recurring = FALSE AND a.specific_date = $4::DATE AND a.start_time <= $2::TIME AND a.end_time >= $3::TIME)
        )
        AND u.id NOT IN (
          SELECT ip.interviewer_id FROM interview_panels ip
          JOIN interviews i ON i.id = ip.interview_id
          WHERE i.status = 'scheduled'
            AND i.scheduled_at::DATE = $4::DATE
            AND i.scheduled_at::TIME BETWEEN $2::TIME - INTERVAL '30 minutes' AND $3::TIME + INTERVAL '30 minutes'
        )
      ORDER BY u.first_name
    `, params);

    res.json(rows);
  } catch (err) {
    logger.error("Check availability error", err);
    res.status(500).json({ error: "Failed to check availability" });
  }
});

export { router as calendarRouter };
