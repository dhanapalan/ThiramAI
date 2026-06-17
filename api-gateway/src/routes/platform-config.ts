import { Router, Request, Response } from "express";
import { authenticate, requireAnyPermission } from "../middleware/auth";
import {
  getFeatureFlags,
  updateFeatureFlag,
  getAiModels,
  updateAiModel,
} from "../controllers/platform-config";
import { db } from "../db";

const router = Router();

// ── Active job prompt categories — filtered by company's preferred_categories ─────────
router.get("/job-categories", authenticate, async (req: Request, res: Response) => {
  try {
    const authReq = req as any;
    const companyId = authReq.user?.companyId;

    let preferredSlugs: string[] = [];
    if (companyId) {
      const { rows: co } = await db.query(
        `SELECT preferred_categories FROM companies WHERE id = $1`,
        [companyId]
      );
      preferredSlugs = co[0]?.preferred_categories ?? [];
    }

    const { rows } = await db.query(
      `SELECT id, name, slug, icon, prompts, sort_order
       FROM job_prompt_categories
       WHERE is_active = TRUE
         ${preferredSlugs.length > 0 ? "AND slug = ANY($1)" : ""}
       ORDER BY sort_order, name`,
      preferredSlugs.length > 0 ? [preferredSlugs] : []
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: "Internal server error" });
  }
});

// Platform config should be admin-only or have a specific permission.
router.use(authenticate, requireAnyPermission("manage_users"));

router.get("/feature-flags", getFeatureFlags);
router.put("/feature-flags/:id", updateFeatureFlag);

router.get("/ai-models", getAiModels);
router.put("/ai-models/:id", updateAiModel);

export { router as platformConfigRouter };
