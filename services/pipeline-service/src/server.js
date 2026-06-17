const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const { createLogger } = require("../../shared/utils/logger");
const pipelineRoutes = require("./routes/pipeline.routes");

const logger = createLogger("pipeline-service");
const app = express();
const PORT = process.env.PORT || 4006;

app.use(helmet());
app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => res.json({ status: "ok", service: "pipeline-service" }));

app.use("/", pipelineRoutes);

app.listen(PORT, () => {
  logger.info(`Pipeline Service listening on port ${PORT}`);
});
