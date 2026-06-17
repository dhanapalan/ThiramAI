import { Router, Response, Request } from "express";
import Stripe from "stripe";
import { db } from "../db";
import { authenticate, requireAnyPermission, AuthRequest } from "../middleware/auth";
import { logger } from "../logger";

export const billingRouter = Router();

// ─── Stripe client (lazy — graceful if not configured) ───────────────────────

function getStripe(): Stripe | null {
  if (!process.env.STRIPE_SECRET_KEY) return null;
  return new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: "2024-06-20" });
}

// ─── helpers ─────────────────────────────────────────────────────────────────

function cid(req: AuthRequest): string {
  const id = req.user!.companyId;
  if (!id) throw new Error("No companyId on token");
  return id;
}

/** Current period string YYYY-MM */
function currentPeriod() {
  return new Date().toISOString().slice(0, 7);
}

/** Fetch subscription + plan for a company, creating a free sub if absent */
async function getOrCreateSubscription(companyId: string) {
  const { rows } = await db.query<{
    sub_id: string; plan_id: string; plan_name: string; display_name: string;
    status: string; billing_cycle: string; stripe_customer_id: string | null;
    stripe_subscription_id: string | null; cancel_at_period_end: boolean;
    current_period_start: Date | null; current_period_end: Date | null;
    trial_end: Date | null; price_monthly: string; price_yearly: string;
    max_active_jobs: number; max_users: number; max_ai_calls_month: number;
    max_bgv_month: number; features: string[];
  }>(
    `SELECT cs.id AS sub_id, cs.plan_id, sp.name AS plan_name, sp.display_name,
       cs.status, cs.billing_cycle,
       cs.stripe_customer_id, cs.stripe_subscription_id,
       cs.cancel_at_period_end, cs.current_period_start, cs.current_period_end,
       cs.trial_end, sp.price_monthly, sp.price_yearly,
       sp.max_active_jobs, sp.max_users, sp.max_ai_calls_month, sp.max_bgv_month,
       sp.features
     FROM company_subscriptions cs
     JOIN subscription_plans sp ON sp.id = cs.plan_id
     WHERE cs.company_id = $1`,
    [companyId]
  );

  if (rows.length) return rows[0];

  // Auto-create free subscription
  await db.query(
    `INSERT INTO company_subscriptions (company_id, plan_id, status)
     SELECT $1, id, 'active' FROM subscription_plans WHERE name = 'free'
     ON CONFLICT (company_id) DO NOTHING`,
    [companyId]
  );
  const { rows: r2 } = await db.query<typeof rows[0]>(
    `SELECT cs.id AS sub_id, cs.plan_id, sp.name AS plan_name, sp.display_name,
       cs.status, cs.billing_cycle,
       cs.stripe_customer_id, cs.stripe_subscription_id,
       cs.cancel_at_period_end, cs.current_period_start, cs.current_period_end,
       cs.trial_end, sp.price_monthly, sp.price_yearly,
       sp.max_active_jobs, sp.max_users, sp.max_ai_calls_month, sp.max_bgv_month,
       sp.features
     FROM company_subscriptions cs
     JOIN subscription_plans sp ON sp.id = cs.plan_id
     WHERE cs.company_id = $1`,
    [companyId]
  );
  return r2[0];
}

/** Compute live usage for a company */
async function getUsage(companyId: string) {
  const period = currentPeriod();
  const { rows } = await db.query<{
    active_jobs: string; active_users: string;
    ai_calls: string; bgv_checks: string;
  }>(
    `SELECT
       (SELECT COUNT(*) FROM jobs WHERE company_id = $1 AND status = 'open')           AS active_jobs,
       (SELECT COUNT(*) FROM users WHERE company_id = $1 AND status = 'active')        AS active_users,
       COALESCE((SELECT count FROM usage_records WHERE company_id=$1 AND metric='ai_call'    AND period=$2), 0) AS ai_calls,
       COALESCE((SELECT count FROM usage_records WHERE company_id=$1 AND metric='bgv_check'  AND period=$2), 0) AS bgv_checks`,
    [companyId, period]
  );
  const r = rows[0];
  return {
    activeJobs:  parseInt(r.active_jobs, 10),
    activeUsers: parseInt(r.active_users, 10),
    aiCallsMonth: parseInt(r.ai_calls, 10),
    bgvChecksMonth: parseInt(r.bgv_checks, 10),
    period,
  };
}

// ─── Increment usage (exported for use by other routes) ───────────────────────
export async function incrementUsage(companyId: string, metric: string, amount = 1) {
  const period = currentPeriod();
  await db.query(
    `INSERT INTO usage_records (company_id, metric, period, count)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (company_id, metric, period)
     DO UPDATE SET count = usage_records.count + $4, updated_at = NOW()`,
    [companyId, metric, period, amount]
  );
}

// ─── GET /api/billing/plans ───────────────────────────────────────────────────
billingRouter.get("/plans", async (_req: Request, res: Response) => {
  const { rows } = await db.query(
    `SELECT id, name, display_name, price_monthly, price_yearly,
       max_active_jobs, max_users, max_ai_calls_month, max_bgv_month,
       features, sort_order
     FROM subscription_plans
     WHERE is_active = TRUE
     ORDER BY sort_order`
  );
  res.json({ plans: rows });
});

// ─── All routes below require auth ────────────────────────────────────────────
billingRouter.use(authenticate);

// ─── GET /api/billing/subscription ───────────────────────────────────────────
billingRouter.get("/subscription", requireAnyPermission("view_billing", "manage_billing"), async (req: AuthRequest, res: Response) => {
  const sub = await getOrCreateSubscription(cid(req));
  const usage = await getUsage(cid(req));
  res.json({ subscription: sub, usage });
});

// ─── GET /api/billing/usage ───────────────────────────────────────────────────
billingRouter.get("/usage", requireAnyPermission("view_billing", "manage_billing"), async (req: AuthRequest, res: Response) => {
  const usage = await getUsage(cid(req));
  res.json(usage);
});

// ─── GET /api/billing/invoices ────────────────────────────────────────────────
billingRouter.get("/invoices", requireAnyPermission("view_billing", "manage_billing"), async (req: AuthRequest, res: Response) => {
  const page  = Math.max(1, parseInt(req.query.page as string || "1", 10));
  const limit = 20;
  const offset = (page - 1) * limit;

  const { rows } = await db.query(
    `SELECT id, stripe_invoice_id, amount_cents, currency, status,
       description, pdf_url, hosted_url, period_start, period_end,
       due_date, paid_at, created_at
     FROM invoices
     WHERE company_id = $1
     ORDER BY created_at DESC
     LIMIT $2 OFFSET $3`,
    [cid(req), limit, offset]
  );
  const { rows: countRows } = await db.query(
    `SELECT COUNT(*) FROM invoices WHERE company_id = $1`, [cid(req)]
  );
  res.json({ invoices: rows, total: parseInt(countRows[0].count, 10), page, limit });
});

// ─── POST /api/billing/checkout ──────────────────────────────────────────────
// Create a Stripe Checkout session to subscribe/upgrade
billingRouter.post("/checkout", requireAnyPermission("manage_billing"), async (req: AuthRequest, res: Response) => {
  const stripe = getStripe();
  if (!stripe) {
    res.status(503).json({ error: "Stripe is not configured on this server" });
    return;
  }

  const { planName, billingCycle = "monthly" } = req.body as {
    planName: string; billingCycle?: "monthly" | "yearly";
  };

  // Validate plan
  const { rows: planRows } = await db.query(
    `SELECT id, display_name, stripe_monthly_price_id, stripe_yearly_price_id
     FROM subscription_plans WHERE name = $1 AND is_active = TRUE`,
    [planName]
  );
  if (!planRows.length) { res.status(404).json({ error: "Plan not found" }); return; }
  const plan = planRows[0];

  const priceId = billingCycle === "yearly"
    ? plan.stripe_yearly_price_id
    : plan.stripe_monthly_price_id;

  if (!priceId) {
    res.status(400).json({ error: `No Stripe price configured for ${planName} ${billingCycle}` });
    return;
  }

  // Get/create Stripe customer for the company
  const sub = await getOrCreateSubscription(cid(req));
  let customerId = sub.stripe_customer_id;

  if (!customerId) {
    const { rows: compRows } = await db.query(
      `SELECT name, billing_email FROM companies WHERE id = $1`, [cid(req)]
    );
    const comp = compRows[0];
    const customer = await stripe.customers.create({
      name: comp.name,
      email: comp.billing_email ?? undefined,
      metadata: { companyId: cid(req) },
    });
    customerId = customer.id;
    await db.query(
      `UPDATE company_subscriptions SET stripe_customer_id = $1, updated_at = NOW()
       WHERE company_id = $2`,
      [customerId, cid(req)]
    );
  }

  const appUrl = process.env.CANDIDATE_APP_URL ?? "http://localhost:3001";
  const session = await stripe.checkout.sessions.create({
    customer: customerId,
    mode: "subscription",
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: `${appUrl}/billing?checkout=success`,
    cancel_url:  `${appUrl}/billing?checkout=canceled`,
    subscription_data: {
      metadata: { companyId: cid(req), planName },
    },
    allow_promotion_codes: true,
  });

  res.json({ url: session.url });
});

// ─── POST /api/billing/portal ─────────────────────────────────────────────────
// Open Stripe customer portal (manage payment method, cancel, invoices)
billingRouter.post("/portal", requireAnyPermission("manage_billing"), async (req: AuthRequest, res: Response) => {
  const stripe = getStripe();
  if (!stripe) { res.status(503).json({ error: "Stripe is not configured" }); return; }

  const sub = await getOrCreateSubscription(cid(req));
  if (!sub.stripe_customer_id) {
    res.status(400).json({ error: "No Stripe customer on file. Please subscribe first." });
    return;
  }

  const appUrl = process.env.CANDIDATE_APP_URL ?? "http://localhost:3001";
  const session = await stripe.billingPortal.sessions.create({
    customer: sub.stripe_customer_id,
    return_url: `${appUrl}/billing`,
  });

  res.json({ url: session.url });
});

// ─── POST /api/billing/cancel ─────────────────────────────────────────────────
// Schedule subscription cancellation at period end
billingRouter.post("/cancel", requireAnyPermission("manage_billing"), async (req: AuthRequest, res: Response) => {
  const stripe = getStripe();
  const sub = await getOrCreateSubscription(cid(req));

  if (stripe && sub.stripe_subscription_id) {
    await stripe.subscriptions.update(sub.stripe_subscription_id, {
      cancel_at_period_end: true,
    });
  }

  await db.query(
    `UPDATE company_subscriptions
     SET cancel_at_period_end = TRUE, updated_at = NOW()
     WHERE company_id = $1`,
    [cid(req)]
  );

  res.json({ ok: true, message: "Subscription will cancel at the end of the current billing period." });
});

// ─── POST /api/billing/reactivate ────────────────────────────────────────────
billingRouter.post("/reactivate", requireAnyPermission("manage_billing"), async (req: AuthRequest, res: Response) => {
  const stripe = getStripe();
  const sub = await getOrCreateSubscription(cid(req));

  if (stripe && sub.stripe_subscription_id) {
    await stripe.subscriptions.update(sub.stripe_subscription_id, {
      cancel_at_period_end: false,
    });
  }

  await db.query(
    `UPDATE company_subscriptions
     SET cancel_at_period_end = FALSE, updated_at = NOW()
     WHERE company_id = $1`,
    [cid(req)]
  );

  res.json({ ok: true });
});

// ─── POST /api/billing/webhook ────────────────────────────────────────────────
// Raw body needed — handled via captureRawBody middleware at mount site
billingRouter.post("/webhook", async (req: Request & { rawBody?: Buffer }, res: Response) => {
  const stripe = getStripe();
  if (!stripe) { res.status(200).send("ok"); return; }

  const sig = req.headers["stripe-signature"] as string;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) { res.status(200).send("ok"); return; }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(req.rawBody ?? Buffer.alloc(0), sig, webhookSecret);
  } catch (err) {
    logger.warn("Stripe webhook signature verification failed", { err });
    res.status(400).json({ error: "Invalid signature" });
    return;
  }

  try {
    await handleStripeEvent(event);
  } catch (err) {
    logger.error("Error processing Stripe event", { type: event.type, err });
  }

  res.json({ received: true });
});

// ─── Stripe event handler ─────────────────────────────────────────────────────
async function handleStripeEvent(event: Stripe.Event) {
  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated": {
      const sub = event.data.object as Stripe.Subscription;
      const companyId = sub.metadata?.companyId;
      const planName  = sub.metadata?.planName ?? "starter";
      if (!companyId) break;

      const { rows: planRows } = await db.query(
        `SELECT id FROM subscription_plans WHERE name = $1`, [planName]
      );
      if (!planRows.length) break;

      await db.query(
        `INSERT INTO company_subscriptions
           (company_id, plan_id, stripe_subscription_id, status,
            billing_cycle, current_period_start, current_period_end,
            cancel_at_period_end, trial_end, updated_at)
         VALUES ($1, $2, $3, $4, $5, to_timestamp($6), to_timestamp($7), $8, $9, NOW())
         ON CONFLICT (company_id) DO UPDATE SET
           plan_id                = EXCLUDED.plan_id,
           stripe_subscription_id = EXCLUDED.stripe_subscription_id,
           status                 = EXCLUDED.status,
           billing_cycle          = EXCLUDED.billing_cycle,
           current_period_start   = EXCLUDED.current_period_start,
           current_period_end     = EXCLUDED.current_period_end,
           cancel_at_period_end   = EXCLUDED.cancel_at_period_end,
           trial_end              = EXCLUDED.trial_end,
           updated_at             = NOW()`,
        [
          companyId,
          planRows[0].id,
          sub.id,
          sub.status,
          (sub.items.data[0]?.plan?.interval === "year") ? "yearly" : "monthly",
          sub.current_period_start,
          sub.current_period_end,
          sub.cancel_at_period_end,
          sub.trial_end ?? null,
        ]
      );
      break;
    }

    case "customer.subscription.deleted": {
      const sub = event.data.object as Stripe.Subscription;
      const companyId = sub.metadata?.companyId;
      if (!companyId) break;

      // Downgrade to free on cancellation
      await db.query(
        `UPDATE company_subscriptions
         SET plan_id = (SELECT id FROM subscription_plans WHERE name = 'free'),
             status = 'canceled',
             stripe_subscription_id = NULL,
             cancel_at_period_end = FALSE,
             canceled_at = NOW(),
             updated_at = NOW()
         WHERE company_id = $1`,
        [companyId]
      );
      break;
    }

    case "invoice.paid": {
      const inv = event.data.object as Stripe.Invoice;
      const customerId = typeof inv.customer === "string" ? inv.customer : inv.customer?.id;
      if (!customerId) break;

      const { rows } = await db.query(
        `SELECT company_id FROM company_subscriptions WHERE stripe_customer_id = $1`,
        [customerId]
      );
      if (!rows.length) break;
      const companyId = rows[0].company_id;

      await db.query(
        `INSERT INTO invoices
           (company_id, stripe_invoice_id, amount_cents, currency, status,
            description, pdf_url, hosted_url, period_start, period_end, paid_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,
           CASE WHEN $9::bigint IS NOT NULL THEN to_timestamp($9::bigint) ELSE NULL END,
           CASE WHEN $10::bigint IS NOT NULL THEN to_timestamp($10::bigint) ELSE NULL END,
           NOW())
         ON CONFLICT (stripe_invoice_id) DO UPDATE SET
           status = 'paid', paid_at = NOW(), pdf_url = EXCLUDED.pdf_url`,
        [
          companyId,
          inv.id,
          inv.amount_paid,
          inv.currency,
          "paid",
          inv.description ?? `Invoice ${inv.number}`,
          inv.invoice_pdf ?? null,
          inv.hosted_invoice_url ?? null,
          inv.period_start ?? null,
          inv.period_end ?? null,
        ]
      );
      break;
    }

    case "invoice.payment_failed": {
      const inv = event.data.object as Stripe.Invoice;
      const customerId = typeof inv.customer === "string" ? inv.customer : inv.customer?.id;
      if (!customerId) break;

      const { rows } = await db.query(
        `SELECT company_id FROM company_subscriptions WHERE stripe_customer_id = $1`,
        [customerId]
      );
      if (!rows.length) break;

      await db.query(
        `UPDATE company_subscriptions SET status = 'past_due', updated_at = NOW()
         WHERE company_id = $1`,
        [rows[0].company_id]
      );

      await db.query(
        `INSERT INTO invoices
           (company_id, stripe_invoice_id, amount_cents, currency, status,
            description, pdf_url, hosted_url)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (stripe_invoice_id) DO UPDATE SET status = 'open'`,
        [
          rows[0].company_id,
          inv.id,
          inv.amount_due,
          inv.currency,
          "open",
          inv.description ?? `Invoice ${inv.number}`,
          inv.invoice_pdf ?? null,
          inv.hosted_invoice_url ?? null,
        ]
      );
      break;
    }

    default:
      break;
  }
}
