const repo = require("../repositories/job.repository");
const { publish } = require("../../../shared/events/eventBus");

function checkTenant(job, user) {
  if (!user.roles.includes("admin") && user.companyId && job.company_id !== user.companyId) {
    throw new Error("FORBIDDEN");
  }
}

exports.listJobs = async (query, user) => {
  return repo.findAll(query, user);
};

exports.listAssignedJobs = async (userId) => {
  return repo.findAssigned(userId);
};

exports.createJob = async (data, user, ip) => {
  const job = await repo.create({
    companyId: user.companyId,
    title: data.title,
    description: data.description,
    department: data.department,
    location: data.location,
    employmentType: data.employmentType,
    salaryMin: data.salaryMin,
    salaryMax: data.salaryMax,
    createdBy: user.userId,
  });
  await repo.auditLog(user.userId, "create_job", "jobs", job.id, ip);
  await publish("job.created", { jobId: job.id, companyId: user.companyId }).catch(() => {});
  return job;
};

exports.createJobFromJd = async (data, user, ip) => {
  const {
    title, summary, responsibilities, requiredSkills, niceToHaveSkills,
    salaryBand, kpis, qualifications, employmentType, location, department,
  } = data;

  // Build full description
  const parts = [];
  if (summary) parts.push(`## About the Role\n${summary}`);
  if (responsibilities?.length) parts.push(`## Responsibilities\n${responsibilities.map((r) => `- ${r}`).join("\n")}`);
  if (qualifications?.length) parts.push(`## Qualifications\n${qualifications.map((q) => `- ${q}`).join("\n")}`);
  if (niceToHaveSkills?.length) parts.push(`## Nice to Have\n${niceToHaveSkills.map((s) => `- ${s}`).join("\n")}`);
  if (kpis?.length) parts.push(`## Key Performance Indicators\n${kpis.map((k) => `- ${k}`).join("\n")}`);
  if (salaryBand?.min || salaryBand?.max) {
    const cur = salaryBand.currency || "USD";
    parts.push(`## Compensation\n${cur} ${salaryBand.min?.toLocaleString() ?? "—"} – ${salaryBand.max?.toLocaleString() ?? "—"}`);
  }

  const description = parts.join("\n\n");
  const allSkills = [...(requiredSkills || []), ...(niceToHaveSkills || [])];

  const job = await repo.createWithSkills({
    companyId: user.companyId,
    title, description, department, location, employmentType,
    salaryMin: salaryBand?.min, salaryMax: salaryBand?.max,
    createdBy: user.userId,
  }, allSkills);

  await repo.auditLog(user.userId, "create_job_from_jd", "jobs", job.id, ip);
  return { ...job, skills: allSkills };
};

exports.getJobById = async (id, user) => {
  const job = await repo.findById(id);
  if (!job) return null;
  checkTenant(job, user);
  const skills = await repo.getSkills(id);
  return { ...job, skills };
};

exports.updateJob = async (id, data, user) => {
  const existing = await repo.findRaw(id);
  if (!existing) return null;
  checkTenant(existing, user);
  return repo.update(id, data);
};

exports.deleteJob = async (id, user, ip) => {
  const existing = await repo.findRaw(id);
  if (!existing) return false;
  checkTenant(existing, user);
  await repo.remove(id);
  await repo.auditLog(user.userId, "delete_job", "jobs", id, ip);
  return true;
};

exports.getVersions = async (jobId) => {
  return repo.findVersions(jobId);
};

exports.getHistory = async (jobId) => {
  return repo.findStatusHistory(jobId);
};
