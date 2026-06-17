const { Router } = require("express");
const { authenticate, requirePermission } = require("/app/shared/middleware/auth");
const controller = require("../controllers/resume.controller");

const router = Router();
router.use(authenticate);

router.post("/upload/:candidateId", requirePermission("edit_candidate"), controller.upload);
router.get("/candidate/:candidateId", requirePermission("view_candidates"), controller.listByCandidate);
router.get("/:id", requirePermission("view_candidates"), controller.getById);
router.get("/:id/view", requirePermission("view_candidates"), controller.convertAsPdf);
router.get("/:id/download", requirePermission("view_candidates"), controller.download);
router.delete("/:id", requirePermission("edit_candidate"), controller.remove);

module.exports = router;
