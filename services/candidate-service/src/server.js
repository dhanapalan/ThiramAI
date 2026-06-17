const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const { createLogger } = require("../../shared/utils/logger");
const candidateRoutes = require("./routes/candidate.routes");

const logger = createLogger("candidate-service");
const app = express();
const PORT = process.env.PORT || 4003;

app.use(helmet());
app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => res.json({ status: "ok", service: "candidate-service" }));

app.use("/", candidateRoutes);

app.listen(PORT, () => {
  logger.info(`Candidate Service listening on port ${PORT}`);
});
