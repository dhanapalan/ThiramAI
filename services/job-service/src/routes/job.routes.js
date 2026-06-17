const { Router } = require("express");
const { authenticate, requirePermission, requireAnyPermission } = require("../../../shared/middleware/auth");
const controller = require("../controllers/job.controller");

const router = Router();
router.use(authenticate);

router.get("/",             requireAnyPermission("view_jobs", "create_job"), controller.list);
router.get("/assigned",     requirePermission("view_assigned_jobs"),         controller.listAssigned);
router.post("/",            requirePermission("create_job"),                  controller.create);
router.post("/from-jd",     requirePermission("create_job"),                  controller.createFromJd);
router.post("/:id/upload-resume", requirePermission("create_job"),             controller.uploadResume);
router.get("/:id",          requireAnyPermission("view_jobs", "create_job"), controller.getById);
router.patch("/:id",        requirePermission("edit_job"),                    controller.update);
router.delete("/:id",       requirePermission("delete_job"),                  controller.remove);
router.get("/:id/versions", requireAnyPermission("view_jobs", "create_job"), controller.getVersions);
router.get("/:id/history",  requireAnyPermission("view_jobs", "create_job"), controller.getHistory);

module.exports = router;
