module.exports = {
  JWT_ISSUER: "hiring-platform",
  JWT_AUDIENCE_USER: "hp:user",
  JWT_AUDIENCE_CANDIDATE: "hp:candidate",

  JOB_STATUSES: ["draft", "open", "paused", "closed"],
  APPLICATION_STATUSES: [
    "applied",
    "screening",
    "interviewing",
    "offered",
    "hired",
    "rejected",
    "withdrawn",
  ],
  CANDIDATE_STATUSES: ["new", "active", "passive", "blacklisted", "archived"],

  STAGE_TO_APP_STATUS: {
    applied: "applied",
    screening: "screening",
    interview: "interviewing",
    assessment: "interviewing",
    offer: "offered",
    hired: "hired",
    rejected: "rejected",
  },
};
