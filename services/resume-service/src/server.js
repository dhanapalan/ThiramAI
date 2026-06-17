const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const path = require("path");
const { createLogger } = require("../../shared/utils/logger");
const resumeRoutes = require("./routes/resume.routes");

const logger = createLogger("resume-service");
const app = express();
const PORT = process.env.PORT || 4004;

app.use(helmet());
app.use(cors());
app.use(express.json());

// Serve uploaded files
app.use("/uploads", express.static(path.join(__dirname, "../uploads")));

app.get("/health", (_req, res) => res.json({ status: "ok", service: "resume-service" }));

app.use("/", resumeRoutes);

app.listen(PORT, () => {
  logger.info(`Resume Service listening on port ${PORT}`);
});
