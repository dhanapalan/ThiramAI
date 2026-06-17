const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const { createLogger } = require("../../shared/utils/logger");
const companyRoutes = require("./routes/company.routes");

const logger = createLogger("company-service");
const app = express();
const PORT = process.env.PORT || 4001;

app.use(helmet());
app.use(cors());
app.use(express.json({ limit: "12mb" }));

app.get("/health", (_req, res) => res.json({ status: "ok", service: "company-service" }));

app.use("/", companyRoutes);

app.listen(PORT, () => {
  logger.info(`Company Service listening on port ${PORT}`);
});
