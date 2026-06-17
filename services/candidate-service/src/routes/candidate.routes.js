const { Router } = require("express");
const { authenticate, requirePermission } = require("../../../shared/middleware/auth");
const controller = require("../controllers/candidate.controller");

const router = Router();
router.use(authenticate);

router.get("/",                      requirePermission("view_candidates"),          controller.list);
router.get("/submitted",             requirePermission("manage_agency_candidates"), controller.listSubmitted);
router.get("/:id",                   requirePermission("view_candidates"),          controller.getById);
router.patch("/:id",                 requirePermission("edit_candidate"),           controller.update);
router.put("/:id/skills",           requirePermission("edit_candidate"),           controller.setSkills);
router.post("/:id/experience",      requirePermission("edit_candidate"),           controller.addExperience);
router.post("/:id/education",       requirePermission("edit_candidate"),           controller.addEducation);

module.exports = router;
