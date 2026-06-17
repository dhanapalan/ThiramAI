import { Router, Response } from "express";
import { db } from "../db";
import { logger } from "../logger";
import {
  authenticate,
  AuthRequest,
  requireRole,
  requirePermission,
} from "../middleware/auth";

export const companiesRouter = Router();

companiesRouter.use(authenticate);

// ───────── GET /companies — list companies (admin only) ─────────
companiesRouter.get(
  "/",
  requireRole("admin"),
  async (_req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT id, name, slug, logo_url, domain, industry, tagline, currency,
                preferred_categories, is_active, created_at,
                (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id) AS user_count
         FROM companies c
         ORDER BY c.created_at DESC`
      );

      res.json(
        rows.map((c: any) => ({
          id: c.id,
          name: c.name,
          slug: c.slug,
          logoUrl: c.logo_url,
          domain: c.domain,
          industry: c.industry,
          tagline: c.tagline,
          currency: c.currency,
          preferredCategories: c.preferred_categories ?? [],
          isActive: c.is_active,
          createdAt: c.created_at,
          userCount: parseInt(c.user_count),
        }))
      );
    } catch (err) {
      logger.error("List companies error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /companies — create company (admin only) ─────────
companiesRouter.post(
  "/",
  requireRole("admin"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { name, slug, logoUrl, domain, industry } = req.body;

      if (!name || !slug) {
        res.status(400).json({ error: "name and slug are required" });
        return;
      }

      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
        res.status(400).json({
          error: "slug must be lowercase alphanumeric with hyphens only",
        });
        return;
      }

      const { rows } = await db.query(
        `INSERT INTO companies (name, slug, logo_url, domain, industry)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, name, slug, logo_url, domain, industry, tagline, currency,
                   preferred_categories, is_active, created_at`,
        [name, slug, logoUrl || null, domain || null, industry || null]
      );

      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address)
         VALUES ($1, 'create_company', 'companies', $2, $3)`,
        [req.user!.userId, rows[0].id, req.ip]
      );

      res.status(201).json(rows[0]);
    } catch (err: any) {
      if (err.code === "23505") {
        res.status(409).json({ error: "Company slug already exists" });
        return;
      }
      logger.error("Create company error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /companies/:id — get single company ─────────
companiesRouter.get(
  "/:id",
  requirePermission("view_company"),
  async (req: AuthRequest, res: Response) => {
    try {
      // Non-admins can only view their own company
      if (
        !req.user!.roles.includes("admin") &&
        req.user!.companyId !== req.params.id
      ) {
        res.status(403).json({ error: "Cross-tenant access denied" });
        return;
      }

      const { rows } = await db.query(
        `SELECT c.id, c.name, c.slug, c.logo_url, c.domain, c.industry,
                c.tagline, c.currency, c.preferred_categories, c.is_active, c.created_at,
                (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id) AS user_count
         FROM companies c WHERE c.id = $1`,
        [req.params.id]
      );

      if (rows.length === 0) {
        res.status(404).json({ error: "Company not found" });
        return;
      }

      const c = rows[0];
      res.json({
        id: c.id,
        name: c.name,
        slug: c.slug,
        logoUrl: c.logo_url,
        domain: c.domain,
        industry: c.industry,
        tagline: c.tagline,
        currency: c.currency,
        preferredCategories: c.preferred_categories ?? [],
        isActive: c.is_active,
        createdAt: c.created_at,
        userCount: parseInt(c.user_count),
      });
    } catch (err) {
      logger.error("Get company error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── PATCH /companies/:id — update company settings ─────────
companiesRouter.patch(
  "/:id",
  requirePermission("view_company"),
  async (req: AuthRequest, res: Response) => {
    try {
      // Non-admins can only update their own company
      if (
        !req.user!.roles.includes("admin") &&
        req.user!.companyId !== req.params.id
      ) {
        res.status(403).json({ error: "Cross-tenant access denied" });
        return;
      }

      const { name, logoUrl, domain, industry, tagline, currency, preferredCategories, isActive } = req.body;
      const setClauses: string[] = ["updated_at = NOW()"];
      const params: any[] = [];
      let idx = 1;

      if (name !== undefined) {
        setClauses.push(`name = $${idx++}`);
        params.push(name);
      }
      if (logoUrl !== undefined) {
        setClauses.push(`logo_url = $${idx++}`);
        params.push(logoUrl);
      }
      if (domain !== undefined) {
        setClauses.push(`domain = $${idx++}`);
        params.push(domain);
      }
      if (industry !== undefined) {
        setClauses.push(`industry = $${idx++}`);
        params.push(industry);
      }
      if (tagline !== undefined) {
        setClauses.push(`tagline = $${idx++}`);
        params.push(tagline);
      }
      if (currency !== undefined) {
        setClauses.push(`currency = $${idx++}`);
        params.push(currency);
      }
      if (preferredCategories !== undefined) {
        setClauses.push(`preferred_categories = $${idx++}`);
        params.push(preferredCategories); // TEXT[] — pass as JS array
      }
      if (isActive !== undefined && req.user!.roles.includes("admin")) {
        setClauses.push(`is_active = $${idx++}`);
        params.push(isActive);
      }

      params.push(req.params.id);
      const { rows } = await db.query(
        `UPDATE companies SET ${setClauses.join(", ")} WHERE id = $${idx}
         RETURNING id, name, slug, logo_url, domain, industry, tagline, currency,
                   preferred_categories, is_active, updated_at`,
        params
      );

      if (rows.length === 0) {
        res.status(404).json({ error: "Company not found" });
        return;
      }

      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
         VALUES ($1, 'update_company', 'companies', $2, $3, $4)`,
        [req.user!.userId, req.params.id, req.ip, JSON.stringify(req.body)]
      );

      const c = rows[0];
      res.json({
        id: c.id,
        name: c.name,
        slug: c.slug,
        logoUrl: c.logo_url,
        domain: c.domain,
        industry: c.industry,
        tagline: c.tagline,
        currency: c.currency,
        preferredCategories: c.preferred_categories ?? [],
        isActive: c.is_active,
        updatedAt: c.updated_at,
      });
    } catch (err) {
      logger.error("Update company error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /companies/:id/settings — get company settings ─────────
companiesRouter.get(
  "/:id/settings",
  requirePermission("view_company"),
  async (req: AuthRequest, res: Response) => {
    try {
      if (
        !req.user!.roles.includes("admin") &&
        req.user!.companyId !== req.params.id
      ) {
        res.status(403).json({ error: "Cross-tenant access denied" });
        return;
      }

      const { rows } = await db.query(
        `SELECT * FROM company_settings WHERE company_id = $1`,
        [req.params.id]
      );

      if (rows.length === 0) {
        res.json({ company_id: req.params.id, smtp_settings: {} });
        return;
      }

      res.json(rows[0]);
    } catch (err) {
      logger.error("Get company settings error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── PATCH /companies/:id/settings — update company settings ─────────
companiesRouter.patch(
  "/:id/settings",
  requirePermission("view_company"),
  async (req: AuthRequest, res: Response) => {
    try {
      if (
        !req.user!.roles.includes("admin") &&
        req.user!.companyId !== req.params.id
      ) {
        res.status(403).json({ error: "Cross-tenant access denied" });
        return;
      }

      const { smtp_settings, ai_settings, logo_url, career_page_url, timezone, default_language, branding_theme } = req.body;
      const setClauses: string[] = ["updated_at = NOW()"];
      const params: any[] = [];
      let idx = 1;

      if (smtp_settings !== undefined) {
        setClauses.push(`smtp_settings = $${idx++}`);
        params.push(JSON.stringify(smtp_settings));
      }
      if (ai_settings !== undefined) {
        setClauses.push(`ai_settings = $${idx++}`);
        params.push(JSON.stringify(ai_settings));
      }
      if (logo_url !== undefined) {
        setClauses.push(`logo_url = $${idx++}`);
        params.push(logo_url);
      }
      if (career_page_url !== undefined) {
        setClauses.push(`career_page_url = $${idx++}`);
        params.push(career_page_url);
      }
      if (timezone !== undefined) {
        setClauses.push(`timezone = $${idx++}`);
        params.push(timezone);
      }
      if (default_language !== undefined) {
        setClauses.push(`default_language = $${idx++}`);
        params.push(default_language);
      }
      if (branding_theme !== undefined) {
        setClauses.push(`branding_theme = $${idx++}`);
        params.push(JSON.stringify(branding_theme));
      }

      params.push(req.params.id);
      
      const { rows } = await db.query(
        `INSERT INTO company_settings (company_id, smtp_settings, ai_settings, logo_url, career_page_url, timezone, default_language, branding_theme)
         VALUES ($${idx}, 
                 $1, 
                 $2, 
                 $3, 
                 $4, 
                 $5, 
                 $6,
                 $7)
         ON CONFLICT (company_id) 
         DO UPDATE SET ${setClauses.join(", ")}
         RETURNING *`,
         [
           smtp_settings ? JSON.stringify(smtp_settings) : null,
           ai_settings ? JSON.stringify(ai_settings) : null,
           logo_url || null,
           career_page_url || null,
           timezone || 'UTC',
           default_language || 'en',
           branding_theme ? JSON.stringify(branding_theme) : '{}',
           req.params.id
         ]
      );

      res.json(rows[0]);
    } catch (err) {
      logger.error("Update company settings error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);
