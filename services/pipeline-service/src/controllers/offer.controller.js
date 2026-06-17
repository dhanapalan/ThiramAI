const offerService = require("../services/offer.service");
const pdfService = require("../services/pdf.service");
const { createLogger } = require("/app/shared/utils/logger");

const logger = createLogger("offer-controller");

const NOTIFICATION_SERVICE_URL = process.env.NOTIFICATION_SERVICE_URL || "http://notification-service:4007";
const CANDIDATE_APP_URL = process.env.CANDIDATE_APP_URL || "http://localhost:3000";

// ─── Helper: fire-and-forget email via notification-service ─────────────────
async function sendOfferEmail(offer) {
  const signingUrl = `${CANDIDATE_APP_URL}/offers/${offer.signing_token}`;
  const expiryStr = offer.expires_at
    ? new Date(offer.expires_at).toLocaleDateString()
    : "7 days";

  const html = `
    <h2>You have received a job offer!</h2>
    <p>Dear ${offer.candidateName},</p>
    <p>We are pleased to offer you the position of <strong>${offer.jobTitle}</strong>.</p>
    ${offer.notes ? `<p>${offer.notes}</p>` : ""}
    <h3>Compensation Summary</h3>
    <ul>
      <li><strong>Annual Salary:</strong> $${Number(offer.salary).toLocaleString()}</li>
      ${offer.bonus > 0 ? `<li><strong>Sign-on Bonus:</strong> $${Number(offer.bonus).toLocaleString()}</li>` : ""}
      ${offer.equity ? `<li><strong>Equity:</strong> ${offer.equity}</li>` : ""}
      <li><strong>Start Date:</strong> ${new Date(offer.start_date).toLocaleDateString()}</li>
    </ul>
    <p>This offer expires on <strong>${expiryStr}</strong>.</p>
    <p>
      <a href="${signingUrl}" style="background:#2563eb;color:#fff;padding:12px 24px;text-decoration:none;border-radius:6px;display:inline-block;">
        Review &amp; Sign Offer
      </a>
    </p>
    <p style="color:#6b7280;font-size:12px;">Or copy this link: ${signingUrl}</p>
  `;

  await fetch(`${NOTIFICATION_SERVICE_URL}/internal/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      to: offer.candidateEmail,
      subject: `Job Offer: ${offer.jobTitle}`,
      html,
    }),
  }).catch((err) => logger.warn("Failed to send offer email", { error: err.message }));
}

// ─── Recruiter routes (authenticated) ───────────────────────────────────────

exports.listOffers = async (req, res) => {
  try {
    const { jobId, candidateId } = req.query;
    const offers = await offerService.listOffers({
      companyId: req.user.companyId,
      jobId,
      candidateId,
    });
    res.json(offers);
  } catch (err) {
    logger.error("List offers error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.getOffer = async (req, res) => {
  try {
    const offer = await offerService.getOffer(req.params.id);
    if (!offer) return res.status(404).json({ error: "Offer not found" });
    res.json(offer);
  } catch (err) {
    logger.error("Get offer error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.createOffer = async (req, res) => {
  try {
    const { candidateId, jobId, salary, bonus, equity, startDate } = req.body;
    if (!candidateId || !jobId) {
      return res.status(400).json({ error: "candidateId and jobId are required" });
    }
    const offer = await offerService.createOffer({
      candidateId,
      jobId,
      salary,
      bonus,
      equity,
      startDate,
      createdBy: req.user.userId,
    });
    res.status(201).json(offer);
  } catch (err) {
    logger.error("Create offer error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.updateOffer = async (req, res) => {
  try {
    const offer = await offerService.updateOffer(req.params.id, req.body);
    if (!offer) return res.status(404).json({ error: "Offer not found or no changes provided" });
    res.json(offer);
  } catch (err) {
    logger.error("Update offer error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.deleteOffer = async (req, res) => {
  try {
    await offerService.deleteOffer(req.params.id);
    res.json({ message: "Offer deleted" });
  } catch (err) {
    logger.error("Delete offer error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.downloadOffer = async (req, res) => {
  try {
    const offer = await offerService.getOffer(req.params.id);
    if (!offer) return res.status(404).json({ error: "Offer not found" });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=Offer_Letter_${offer.candidateName.replace(/\s+/g, "_")}.pdf`
    );
    pdfService.generateOfferPDF(offer, res);
  } catch (err) {
    logger.error("Download offer error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.sendOffer = async (req, res) => {
  try {
    const { expiresInDays = 7, notes } = req.body;
    const offer = await offerService.sendOffer(req.params.id, { expiresInDays, notes });
    const signingUrl = `${CANDIDATE_APP_URL}/offers/${offer.signing_token}`;
    sendOfferEmail(offer); // fire-and-forget
    res.json({ ...offer, signingUrl });
  } catch (err) {
    logger.error("Send offer error", { error: err.message });
    const status = err.message.includes("not found") ? 404 : 400;
    res.status(status).json({ error: err.message });
  }
};

exports.revokeOffer = async (req, res) => {
  try {
    const offer = await offerService.revokeOffer(req.params.id);
    res.json(offer);
  } catch (err) {
    logger.error("Revoke offer error", { error: err.message });
    const status = err.message.includes("not found") ? 404 : 400;
    res.status(status).json({ error: err.message });
  }
};

// ─── Public routes (token-based, no JWT) ────────────────────────────────────

exports.publicGetOffer = async (req, res) => {
  try {
    const offer = await offerService.getOfferByToken(req.params.token);
    if (!offer) return res.status(404).json({ error: "Offer not found or link is invalid" });

    // Strip recruiter-only fields before returning to candidate
    const { signing_token, created_by, ...safeOffer } = offer;
    res.json(safeOffer);
  } catch (err) {
    logger.error("Public get offer error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.publicSignOffer = async (req, res) => {
  try {
    const { action, signatureName } = req.body;
    if (!action) return res.status(400).json({ error: "action is required (accept or decline)" });

    const offer = await offerService.signOffer(req.params.token, { action, signatureName });
    res.json({ success: true, offer_status: offer.offer_status, signed_at: offer.signed_at });
  } catch (err) {
    logger.error("Public sign offer error", { error: err.message });
    const status = err.message.includes("not found") ? 404 : 400;
    res.status(status).json({ error: err.message });
  }
};

exports.publicDownloadOffer = async (req, res) => {
  try {
    const offer = await offerService.getOfferByToken(req.params.token);
    if (!offer) return res.status(404).json({ error: "Offer not found or link is invalid" });
    if (["revoked"].includes(offer.offer_status)) {
      return res.status(410).json({ error: "This offer has been revoked" });
    }

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `inline; filename=Offer_Letter_${offer.candidateName.replace(/\s+/g, "_")}.pdf`
    );
    pdfService.generateOfferPDF(offer, res);
  } catch (err) {
    logger.error("Public download offer error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};
