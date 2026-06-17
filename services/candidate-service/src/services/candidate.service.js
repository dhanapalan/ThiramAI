const repo = require("../repositories/candidate.repository");

exports.listCandidates = async (query, user) => {
  return repo.findAll(query, user);
};

exports.listSubmitted = async (userId) => {
  return repo.findSubmittedByAgency(userId);
};

exports.getCandidateById = async (id) => {
  const candidate = await repo.findById(id);
  if (!candidate) return null;
  const [skills, experience, education, resumes] = await Promise.all([
    repo.getSkills(id),
    repo.getExperience(id),
    repo.getEducation(id),
    repo.getResumes(id),
  ]);
  return { ...candidate, skills, experience, education, resumes };
};

exports.updateCandidate = async (id, data) => {
  return repo.update(id, data);
};

exports.setSkills = async (candidateId, skills) => {
  return repo.replaceSkills(candidateId, skills);
};

exports.addExperience = async (candidateId, data) => {
  return repo.insertExperience(candidateId, data);
};

exports.addEducation = async (candidateId, data) => {
  return repo.insertEducation(candidateId, data);
};
