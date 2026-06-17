import { Request, Response } from "express";
import { db } from "../db";
import { logger } from "../logger";

export const getFeatureFlags = async (req: Request, res: Response) => {
  try {
    const { rows } = await db.query(
      "SELECT id, key, description, enabled, scope FROM feature_flags ORDER BY key ASC"
    );
    res.json(rows);
  } catch (error) {
    logger.error("Failed to fetch feature flags", error);
    res.status(500).json({ error: "Failed to fetch feature flags" });
  }
};

export const updateFeatureFlag = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { enabled } = req.body;
    
    if (typeof enabled !== "boolean") {
      return res.status(400).json({ error: "enabled must be a boolean" });
    }

    const { rows } = await db.query(
      "UPDATE feature_flags SET enabled = $1, updated_at = NOW() WHERE id = $2 RETURNING id, key, description, enabled, scope",
      [enabled, id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: "Feature flag not found" });
    }

    res.json(rows[0]);
  } catch (error) {
    logger.error("Failed to update feature flag", error);
    res.status(500).json({ error: "Failed to update feature flag" });
  }
};

export const getAiModels = async (req: Request, res: Response) => {
  try {
    const { rows } = await db.query(
      "SELECT id, name, provider, endpoint, model, purpose, is_active FROM ai_models ORDER BY name ASC"
    );
    // map DB `is_active` to `isActive` for frontend
    const mapped = rows.map((row: any) => ({
      ...row,
      isActive: row.is_active,
    }));
    res.json(mapped);
  } catch (error) {
    logger.error("Failed to fetch AI models", error);
    res.status(500).json({ error: "Failed to fetch AI models" });
  }
};

export const updateAiModel = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;

    if (typeof isActive !== "boolean") {
      return res.status(400).json({ error: "isActive must be a boolean" });
    }

    const { rows } = await db.query(
      "UPDATE ai_models SET is_active = $1, updated_at = NOW() WHERE id = $2 RETURNING id, name, provider, endpoint, model, purpose, is_active",
      [isActive, id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: "AI model not found" });
    }

    res.json({
      ...rows[0],
      isActive: rows[0].is_active,
    });
  } catch (error) {
    logger.error("Failed to update AI model", error);
    res.status(500).json({ error: "Failed to update AI model" });
  }
};
