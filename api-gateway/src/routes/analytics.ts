import { Router, Response } from "express";
import { db } from "../db";
import { authenticate, requireAnyPermission, AuthRequest } from "../middleware/auth";
import PDFDocument from "pdfkit";
import { createObjectCsvStringifier } from "csv-writer";

export const analyticsRouter = Router();

analyticsRouter.use(authenticate);
analyticsRouter.use(requireAnyPermission("view_reports", "export_reports"));

// ─── helpers ─────────────────────────────────────────────────────────────────

function companyId(req: AuthRequest): string {
  const id = req.user!.companyId;
  if (!id) throw new Error("No companyId on token");
  return id;
}

function parseDateRange(req: AuthRequest): { from?: string; to?: string } {
  return { from: req.query.from as string | undefined, to: req.query.to as string | undefined };
}

// ─── GET /api/analytics/funnel ───────────────────────────────────────────────
analyticsRouter.get("/funnel", async (req: AuthRequest, res: Response) => {
  const cid = companyId(req);
  const { from, to } = parseDateRange(req);
  const jobId = req.query.jobId as string | undefined;

  const conditions: string[] = ["j.company_id = $1"];
  const params: unknown[] = [cid];
  let idx = 2;

  if (from) { conditions.push(`a.applied_at >= $${idx++}`); params.push(from); }
  if (to)   { conditions.push(`a.applied_at <= $${idx++}`); params.push(to); }
  if (jobId) { conditions.push(`a.job_id = $${idx++}`); params.push(jobId); }

  const where = conditions.join(" AND ");

  const { rows } = await db.query<{ status: string; count: string }>(
    `SELECT a.status, COUNT(*) AS count
     FROM applications a
     JOIN jobs j ON j.id = a.job_id
     WHERE ${where}
     GROUP BY a.status
     ORDER BY count DESC`,
    params
  );

  const ORDER = ["applied", "screening", "interview", "offer", "hired", "rejected", "withdrawn"];
  const sorted = [...rows].sort(
    (a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)
  );

  const total = sorted.reduce((s, r) => s + parseInt(r.count, 10), 0);
  const funnel = sorted.map((r, i) => ({
    stage: r.status,
    count: parseInt(r.count, 10),
    conversionFromPrev: i === 0 ? 100 : sorted[i - 1].count === "0"
      ? 0
      : Math.round((parseInt(r.count, 10) / parseInt(sorted[i - 1].count, 10)) * 100),
    conversionFromTop: total === 0 ? 0 : Math.round((parseInt(r.count, 10) / total) * 100),
  }));

  res.json({ total, funnel });
});

// ─── GET /api/analytics/time-to-hire ─────────────────────────────────────────
analyticsRouter.get("/time-to-hire", async (req: AuthRequest, res: Response) => {
  const cid = companyId(req);
  const { from, to } = parseDateRange(req);

  const conditions: string[] = ["j.company_id = $1", "a.hired_at IS NOT NULL"];
  const params: unknown[] = [cid];
  let idx = 2;

  if (from) { conditions.push(`a.hired_at >= $${idx++}`); params.push(from); }
  if (to)   { conditions.push(`a.hired_at <= $${idx++}`); params.push(to); }

  const where = conditions.join(" AND ");

  // Average and median time-to-hire (in days)
  const { rows: overall } = await db.query<{
    avg_days: string; median_days: string; min_days: string; max_days: string; total_hires: string;
  }>(
    `SELECT
       ROUND(AVG(EXTRACT(EPOCH FROM (a.hired_at - a.applied_at)) / 86400))  AS avg_days,
       ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (
         ORDER BY EXTRACT(EPOCH FROM (a.hired_at - a.applied_at)) / 86400
       ))                                                                     AS median_days,
       ROUND(MIN(EXTRACT(EPOCH FROM (a.hired_at - a.applied_at)) / 86400))  AS min_days,
       ROUND(MAX(EXTRACT(EPOCH FROM (a.hired_at - a.applied_at)) / 86400))  AS max_days,
       COUNT(*)                                                               AS total_hires
     FROM applications a
     JOIN jobs j ON j.id = a.job_id
     WHERE ${where}`,
    params
  );

  // Per-job breakdown
  const { rows: byJob } = await db.query<{
    job_id: string; job_title: string; avg_days: string; hires: string;
  }>(
    `SELECT j.id AS job_id, j.title AS job_title,
       ROUND(AVG(EXTRACT(EPOCH FROM (a.hired_at - a.applied_at)) / 86400)) AS avg_days,
       COUNT(*) AS hires
     FROM applications a
     JOIN jobs j ON j.id = a.job_id
     WHERE ${where}
     GROUP BY j.id, j.title
     ORDER BY avg_days ASC
     LIMIT 20`,
    params
  );

  // Monthly trend (last 12 months)
  const { rows: trend } = await db.query<{ month: string; avg_days: string; hires: string }>(
    `SELECT TO_CHAR(DATE_TRUNC('month', a.hired_at), 'YYYY-MM') AS month,
       ROUND(AVG(EXTRACT(EPOCH FROM (a.hired_at - a.applied_at)) / 86400)) AS avg_days,
       COUNT(*) AS hires
     FROM applications a
     JOIN jobs j ON j.id = a.job_id
     WHERE j.company_id = $1
       AND a.hired_at IS NOT NULL
       AND a.hired_at >= NOW() - INTERVAL '12 months'
     GROUP BY month
     ORDER BY month`,
    [cid]
  );

  res.json({
    overall: {
      avgDays: parseInt(overall[0]?.avg_days ?? "0", 10),
      medianDays: parseInt(overall[0]?.median_days ?? "0", 10),
      minDays: parseInt(overall[0]?.min_days ?? "0", 10),
      maxDays: parseInt(overall[0]?.max_days ?? "0", 10),
      totalHires: parseInt(overall[0]?.total_hires ?? "0", 10),
    },
    byJob: byJob.map(r => ({
      jobId: r.job_id,
      jobTitle: r.job_title,
      avgDays: parseInt(r.avg_days, 10),
      hires: parseInt(r.hires, 10),
    })),
    trend: trend.map(r => ({
      month: r.month,
      avgDays: parseInt(r.avg_days, 10),
      hires: parseInt(r.hires, 10),
    })),
  });
});

// ─── GET /api/analytics/source-of-hire ───────────────────────────────────────
analyticsRouter.get("/source-of-hire", async (req: AuthRequest, res: Response) => {
  const cid = companyId(req);
  const { from, to } = parseDateRange(req);

  const conditions: string[] = ["j.company_id = $1"];
  const params: unknown[] = [cid];
  let idx = 2;

  if (from) { conditions.push(`a.applied_at >= $${idx++}`); params.push(from); }
  if (to)   { conditions.push(`a.applied_at <= $${idx++}`); params.push(to); }

  const where = conditions.join(" AND ");

  const { rows } = await db.query<{
    source: string | null; applications: string; hires: string; hire_rate: string;
  }>(
    `SELECT
       COALESCE(a.source, 'direct') AS source,
       COUNT(*) AS applications,
       COUNT(*) FILTER (WHERE a.status = 'hired') AS hires,
       ROUND(
         100.0 * COUNT(*) FILTER (WHERE a.status = 'hired') / NULLIF(COUNT(*), 0), 1
       ) AS hire_rate
     FROM applications a
     JOIN jobs j ON j.id = a.job_id
     WHERE ${where}
     GROUP BY source
     ORDER BY applications DESC`,
    params
  );

  res.json({
    sources: rows.map(r => ({
      source: r.source ?? "direct",
      applications: parseInt(r.applications, 10),
      hires: parseInt(r.hires, 10),
      hireRate: parseFloat(r.hire_rate ?? "0"),
    })),
  });
});

// ─── GET /api/analytics/scorecards ───────────────────────────────────────────
analyticsRouter.get("/scorecards", async (req: AuthRequest, res: Response) => {
  const cid = companyId(req);
  const { from, to } = parseDateRange(req);

  const conditions: string[] = ["j.company_id = $1"];
  const params: unknown[] = [cid];
  let idx = 2;

  if (from) { conditions.push(`i.scheduled_at >= $${idx++}`); params.push(from); }
  if (to)   { conditions.push(`i.scheduled_at <= $${idx++}`); params.push(to); }

  const where = conditions.join(" AND ");

  const { rows } = await db.query<{
    interviewer_id: string;
    name: string;
    email: string;
    interviews_conducted: string;
    avg_technical: string;
    avg_communication: string;
    avg_problem_solving: string;
    avg_overall: string;
    recommend_count: string;
    reject_count: string;
  }>(
    `WITH combined_feedback AS (
       -- Human feedback
       SELECT
         ip.interviewer_id,
         f.technical_score,
         f.communication_score,
         f.problem_solving_score,
         f.recommendation,
         i.id AS interview_id
       FROM interview_panels ip
       JOIN interviews i ON i.id = ip.interview_id
       JOIN interview_feedback f ON f.interview_id = ip.interview_id AND f.interviewer_id = ip.interviewer_id
       WHERE i.company_id = $1

       UNION ALL

       -- AI feedback (mapped to a virtual 'AI Recruiter' or just aggregated)
       SELECT
         '00000000-0000-0000-0000-000000000000'::UUID AS interviewer_id,
         avg_technical AS technical_score,
         avg_communication AS communication_score,
         4.0 AS problem_solving_score, -- Constant or map from other metrics
         (report->>'recommendation') AS recommendation,
         interview_id
       FROM ai_voice_sessions
       WHERE company_id = $1 AND status = 'completed'
     )
     SELECT
       COALESCE(u.id, '00000000-0000-0000-0000-000000000000') AS interviewer_id,
       COALESCE(CONCAT(u.first_name, ' ', u.last_name), 'AI Recruiter') AS name,
       COALESCE(u.email, 'ai@platform.com') AS email,
       COUNT(DISTINCT cf.interview_id) AS interviews_conducted,
       ROUND(AVG(cf.technical_score), 1) AS avg_technical,
       ROUND(AVG(cf.communication_score), 1) AS avg_communication,
       ROUND(AVG(cf.problem_solving_score), 1) AS avg_problem_solving,
       ROUND(AVG((cf.technical_score + cf.communication_score + cf.problem_solving_score) / 3.0), 1) AS avg_overall,
       COUNT(*) FILTER (WHERE cf.recommendation IN ('strong_hire', 'hire', 'strong_yes', 'yes')) AS recommend_count,
       COUNT(*) FILTER (WHERE cf.recommendation IN ('reject', 'no', 'strong_no')) AS reject_count
     FROM combined_feedback cf
     LEFT JOIN users u ON u.id = cf.interviewer_id
     WHERE (u.company_id = $1 OR u.id IS NULL)
     GROUP BY u.id, u.first_name, u.last_name, u.email
     ORDER BY interviews_conducted DESC
     LIMIT 50`,
    params
  );

  res.json({
    scorecards: rows.map(r => ({
      interviewerId: r.interviewer_id,
      name: r.name,
      email: r.email,
      interviewsConducted: parseInt(r.interviews_conducted, 10),
      avgTechnical: parseFloat(r.avg_technical ?? "0"),
      avgCommunication: parseFloat(r.avg_communication ?? "0"),
      avgProblemSolving: parseFloat(r.avg_problem_solving ?? "0"),
      avgOverall: parseFloat(r.avg_overall ?? "0"),
      recommendCount: parseInt(r.recommend_count ?? "0", 10),
      rejectCount: parseInt(r.reject_count ?? "0", 10),
    })),
  });
});

// ─── GET /api/analytics/overview ─────────────────────────────────────────────
analyticsRouter.get("/overview", async (req: AuthRequest, res: Response) => {
  const cid = companyId(req);

  const { rows } = await db.query<{
    open_jobs: string;
    total_applications: string;
    total_hires: string;
    avg_time_to_hire: string;
    active_interviews: string;
    pending_offers: string;
  }>(
    `SELECT
       (SELECT COUNT(*) FROM jobs WHERE company_id = $1 AND status = 'open') AS open_jobs,
       (SELECT COUNT(*) FROM applications a JOIN jobs j ON j.id = a.job_id WHERE j.company_id = $1) AS total_applications,
       (SELECT COUNT(*) FROM applications a JOIN jobs j ON j.id = a.job_id WHERE j.company_id = $1 AND a.status = 'hired') AS total_hires,
       (SELECT ROUND(AVG(EXTRACT(EPOCH FROM (hired_at - a.applied_at)) / 86400))
        FROM applications a JOIN jobs j ON j.id = a.job_id
        WHERE j.company_id = $1 AND a.hired_at IS NOT NULL
          AND a.hired_at >= NOW() - INTERVAL '90 days') AS avg_time_to_hire,
       (SELECT COUNT(*) FROM interviews i JOIN jobs j ON j.id = i.job_id WHERE j.company_id = $1 AND i.status IN ('scheduled','confirmed')) AS active_interviews,
       (SELECT COUNT(*) FROM offers o JOIN jobs j ON j.id = o.job_id WHERE j.company_id = $1 AND o.offer_status = 'sent') AS pending_offers`,
    [cid]
  );

  const r = rows[0];
  res.json({
    openJobs: parseInt(r.open_jobs, 10),
    totalApplications: parseInt(r.total_applications, 10),
    totalHires: parseInt(r.total_hires, 10),
    avgTimeToHire: parseInt(r.avg_time_to_hire ?? "0", 10),
    activeInterviews: parseInt(r.active_interviews, 10),
    pendingOffers: parseInt(r.pending_offers, 10),
  });
});

// ─── GET /api/analytics/export/csv ───────────────────────────────────────────
analyticsRouter.get("/export/csv", requireAnyPermission("export_reports"), async (req: AuthRequest, res: Response) => {
  const report = req.query.report as string;
  const cid = companyId(req);

  let records: Record<string, unknown>[] = [];
  let filename = "report.csv";

  if (report === "funnel") {
    const { rows } = await db.query<{ status: string; count: string }>(
      `SELECT a.status, COUNT(*) AS count
       FROM applications a JOIN jobs j ON j.id = a.job_id
       WHERE j.company_id = $1 GROUP BY a.status ORDER BY count DESC`,
      [cid]
    );
    records = rows.map(r => ({ Stage: r.status, Applications: r.count }));
    filename = "funnel-report.csv";

  } else if (report === "time-to-hire") {
    const { rows } = await db.query<{ job_title: string; avg_days: string; hires: string }>(
      `SELECT j.title AS job_title,
         ROUND(AVG(EXTRACT(EPOCH FROM (a.hired_at - a.applied_at)) / 86400)) AS avg_days,
         COUNT(*) AS hires
       FROM applications a JOIN jobs j ON j.id = a.job_id
       WHERE j.company_id = $1 AND a.hired_at IS NOT NULL
       GROUP BY j.title ORDER BY avg_days`,
      [cid]
    );
    records = rows.map(r => ({ "Job Title": r.job_title, "Avg Days to Hire": r.avg_days, "Total Hires": r.hires }));
    filename = "time-to-hire.csv";

  } else if (report === "source-of-hire") {
    const { rows } = await db.query<{ source: string; applications: string; hires: string }>(
      `SELECT COALESCE(a.source, 'direct') AS source, COUNT(*) AS applications,
         COUNT(*) FILTER (WHERE a.status = 'hired') AS hires
       FROM applications a JOIN jobs j ON j.id = a.job_id
       WHERE j.company_id = $1 GROUP BY source ORDER BY applications DESC`,
      [cid]
    );
    records = rows.map(r => ({ Source: r.source, Applications: r.applications, Hires: r.hires }));
    filename = "source-of-hire.csv";

  } else if (report === "scorecards") {
    const { rows } = await db.query<{
      name: string; email: string; interviews_conducted: string;
      avg_technical: string; avg_communication: string; avg_problem_solving: string;
    }>(
      `SELECT CONCAT(u.first_name, ' ', u.last_name) AS name, u.email, COUNT(DISTINCT ip.interview_id) AS interviews_conducted,
         ROUND(AVG(f.technical_score),1) AS avg_technical,
         ROUND(AVG(f.communication_score),1) AS avg_communication,
         ROUND(AVG(f.problem_solving_score),1) AS avg_problem_solving
       FROM interview_panels ip
       JOIN interviews i ON i.id = ip.interview_id
       JOIN jobs j ON j.id = i.job_id
       JOIN users u ON u.id = ip.interviewer_id
       LEFT JOIN interview_feedback f ON f.interview_id = ip.interview_id AND f.interviewer_id = ip.interviewer_id
       WHERE j.company_id = $1 AND u.company_id = $1
       GROUP BY u.id, u.first_name, u.last_name, u.email HAVING COUNT(DISTINCT ip.interview_id) > 0
       ORDER BY interviews_conducted DESC`,
      [cid]
    );
    records = rows.map(r => ({
      Name: r.name, Email: r.email,
      "Interviews Conducted": r.interviews_conducted,
      "Avg Technical": r.avg_technical,
      "Avg Communication": r.avg_communication,
      "Avg Problem Solving": r.avg_problem_solving,
    }));
    filename = "interviewer-scorecards.csv";
  } else {
    res.status(400).json({ error: "Unknown report type. Valid: funnel, time-to-hire, source-of-hire, scorecards" });
    return;
  }

  if (records.length === 0) {
    res.status(204).end();
    return;
  }

  const headers = Object.keys(records[0]).map(k => ({ id: k, title: k }));
  const csvStringifier = createObjectCsvStringifier({ header: headers });
  const csv = csvStringifier.getHeaderString() + csvStringifier.stringifyRecords(records);

  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(csv);
});

// ─── GET /api/analytics/export/pdf ───────────────────────────────────────────
analyticsRouter.get("/export/pdf", requireAnyPermission("export_reports"), async (req: AuthRequest, res: Response) => {
  const report = req.query.report as string;
  const cid = companyId(req);

  const doc = new PDFDocument({ margin: 50, size: "A4" });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${report}-report.pdf"`);
  doc.pipe(res);

  // Header
  doc.fontSize(20).font("Helvetica-Bold").text("Analytics Report", { align: "center" });
  doc.fontSize(11).font("Helvetica").fillColor("#666")
    .text(`Report: ${report}  |  Generated: ${new Date().toLocaleString()}`, { align: "center" });
  doc.moveDown(1.5);

  const drawTableRow = (cols: string[], widths: number[], y: number, isHeader = false) => {
    let x = 50;
    doc.font(isHeader ? "Helvetica-Bold" : "Helvetica").fontSize(9);
    cols.forEach((col, i) => {
      doc.fillColor(isHeader ? "#1d4ed8" : "#111").text(col, x + 4, y + 4, { width: widths[i] - 8, lineBreak: false });
      x += widths[i];
    });
  };

  const drawTableBg = (y: number, height: number, cols: number[], isHeader = false, isEven = false) => {
    let x = 50;
    doc.save();
    cols.forEach(w => {
      doc.rect(x, y, w, height)
        .fillAndStroke(isHeader ? "#eff6ff" : (isEven ? "#f9fafb" : "#ffffff"), "#e5e7eb");
      x += w;
    });
    doc.restore();
  };

  if (report === "funnel") {
    const { rows } = await db.query<{ status: string; count: string }>(
      `SELECT a.status, COUNT(*) AS count FROM applications a JOIN jobs j ON j.id = a.job_id
       WHERE j.company_id = $1 GROUP BY a.status ORDER BY count DESC`,
      [cid]
    );
    doc.fontSize(14).font("Helvetica-Bold").fillColor("#111").text("Application Funnel");
    doc.moveDown(0.5);
    const widths = [220, 120, 120];
    const rowH = 22;
    let y = doc.y;
    drawTableBg(y, rowH, widths, true);
    drawTableRow(["Stage", "Applications", "% of Total"], widths, y, true);
    y += rowH;
    const total = rows.reduce((s, r) => s + parseInt(r.count, 10), 0);
    rows.forEach((r, i) => {
      drawTableBg(y, rowH, widths, false, i % 2 === 0);
      const pct = total ? Math.round(parseInt(r.count, 10) / total * 100) : 0;
      drawTableRow([r.status, r.count, `${pct}%`], widths, y);
      y += rowH;
    });

  } else if (report === "time-to-hire") {
    const { rows } = await db.query<{ job_title: string; avg_days: string; hires: string }>(
      `SELECT j.title AS job_title,
         ROUND(AVG(EXTRACT(EPOCH FROM (a.hired_at - a.applied_at)) / 86400)) AS avg_days,
         COUNT(*) AS hires
       FROM applications a JOIN jobs j ON j.id = a.job_id
       WHERE j.company_id = $1 AND a.hired_at IS NOT NULL
       GROUP BY j.title ORDER BY avg_days`,
      [cid]
    );
    doc.fontSize(14).font("Helvetica-Bold").fillColor("#111").text("Time-to-Hire by Job");
    doc.moveDown(0.5);
    const widths = [260, 120, 80];
    const rowH = 22;
    let y = doc.y;
    drawTableBg(y, rowH, widths, true);
    drawTableRow(["Job Title", "Avg Days to Hire", "Hires"], widths, y, true);
    y += rowH;
    rows.forEach((r, i) => {
      drawTableBg(y, rowH, widths, false, i % 2 === 0);
      drawTableRow([r.job_title, r.avg_days ?? "—", r.hires], widths, y);
      y += rowH;
    });

  } else if (report === "scorecards") {
    const { rows } = await db.query<{
      name: string; email: string; interviews_conducted: string;
      avg_technical: string; avg_communication: string; avg_overall: string;
    }>(
      `SELECT CONCAT(u.first_name, ' ', u.last_name) AS name, u.email, COUNT(DISTINCT ip.interview_id) AS interviews_conducted,
         ROUND(AVG(f.technical_score),1) AS avg_technical,
         ROUND(AVG(f.communication_score),1) AS avg_communication,
         ROUND(AVG((f.technical_score + f.communication_score + f.problem_solving_score)/3.0),1) AS avg_overall
       FROM interview_panels ip
       JOIN interviews i ON i.id = ip.interview_id
       JOIN jobs j ON j.id = i.job_id
       JOIN users u ON u.id = ip.interviewer_id
       LEFT JOIN interview_feedback f ON f.interview_id = ip.interview_id AND f.interviewer_id = ip.interviewer_id
       WHERE j.company_id = $1 AND u.company_id = $1
       GROUP BY u.id, u.first_name, u.last_name, u.email HAVING COUNT(DISTINCT ip.interview_id) > 0
       ORDER BY interviews_conducted DESC`,
      [cid]
    );
    doc.fontSize(14).font("Helvetica-Bold").fillColor("#111").text("Interviewer Scorecards");
    doc.moveDown(0.5);
    const widths = [140, 130, 60, 65, 65, 55];
    const rowH = 22;
    let y = doc.y;
    drawTableBg(y, rowH, widths, true);
    drawTableRow(["Name", "Email", "Interviews", "Technical", "Communication", "Overall"], widths, y, true);
    y += rowH;
    rows.forEach((r, i) => {
      drawTableBg(y, rowH, widths, false, i % 2 === 0);
      drawTableRow([
        r.name, r.email, r.interviews_conducted,
        r.avg_technical ?? "—", r.avg_communication ?? "—", r.avg_overall ?? "—"
      ], widths, y);
      y += rowH;
    });
  } else {
    doc.fontSize(12).fillColor("red").text("Unknown report type. Valid: funnel, time-to-hire, scorecards");
  }

  doc.end();
});
