const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const { createLogger } = require("../../shared/utils/logger");
const jobRoutes = require("./routes/job.routes");

const logger = createLogger("job-service");
const app = express();
const PORT = process.env.PORT || 4002;

app.use(helmet());
app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => res.json({ status: "ok", service: "job-service" }));

app.use("/", jobRoutes);

app.listen(PORT, () => {
  logger.info(`Job Service listening on port ${PORT}`);
});
