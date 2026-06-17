const { Router } = require("express");
const { authenticate, requirePermission, requireAnyPermission } = require("../../../shared/middleware/auth");
const controller = require("../controllers/pipeline.controller");
const offerController = require("../controllers/offer.controller");

const router = Router();

// ── Public offer signing routes (token-based, no JWT required) ───────────────
router.get("/offers/sign/:token", offerController.publicGetOffer);
router.post("/offers/sign/:token", offerController.publicSignOffer);
router.get("/offers/sign/:token/pdf", offerController.publicDownloadOffer);

// ── All routes below require authentication ───────────────────────────────────
router.use(authenticate);

// Pipeline Stages
router.get("/stages", requireAnyPermission("view_pipeline", "manage_pipeline"), controller.listStages);
router.post("/stages", requirePermission("manage_pipeline"), controller.createStage);
router.get("/board", requireAnyPermission("view_pipeline", "manage_pipeline"), controller.board);
router.patch("/:applicationId/move", requirePermission("manage_pipeline"), controller.move);
router.get("/:applicationId/history", requireAnyPermission("view_pipeline", "manage_pipeline"), controller.history);

// Offers
router.get("/offers", requireAnyPermission("view_pipeline", "manage_pipeline"), offerController.listOffers);
router.get("/offers/:id", requireAnyPermission("view_pipeline", "manage_pipeline"), offerController.getOffer);
router.post("/offers", requirePermission("manage_pipeline"), offerController.createOffer);
router.patch("/offers/:id", requirePermission("manage_pipeline"), offerController.updateOffer);
router.delete("/offers/:id", requirePermission("manage_pipeline"), offerController.deleteOffer);
router.get("/offers/:id/download", requireAnyPermission("view_pipeline", "manage_pipeline"), offerController.downloadOffer);
router.patch("/offers/:id/send", requirePermission("manage_pipeline"), offerController.sendOffer);
router.patch("/offers/:id/revoke", requirePermission("manage_pipeline"), offerController.revokeOffer);

module.exports = router;
