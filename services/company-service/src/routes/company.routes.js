const { Router } = require("express");
const { authenticate, requireRole, requirePermission } = require("../../../shared/middleware/auth");
const controller = require("../controllers/company.controller");

const router = Router();
router.use(authenticate);

router.get("/",       requireRole("admin"),                controller.list);
router.post("/",      requireRole("admin"),                controller.create);
router.get("/:id",    requirePermission("view_company"),   controller.getById);
router.patch("/:id",  requirePermission("view_company"),   controller.update);
router.post("/:id/invite", requireRole("admin", "manager"), controller.invite);
router.get("/:id/settings", requirePermission("view_company"), controller.getSettings);
router.put("/:id/settings", requirePermission("view_company"), controller.updateSettings);
router.patch("/:id/settings", requirePermission("view_company"), controller.updateSettings);

module.exports = router;
