module.exports = {
  PORT: parseInt(process.env.PORT, 10) || 3000,
  DATABASE_URL:
    process.env.DATABASE_URL ||
    "postgresql://postgres:postgres@postgres:5432/hiring_platform",
  JWT_SECRET: process.env.JWT_SECRET || "change-me-in-production",
  REDIS_URL: process.env.REDIS_URL || "redis://redis:6379",
  NODE_ENV: process.env.NODE_ENV || "development",
  API_GATEWAY_URL: process.env.API_GATEWAY_URL || "http://api-gateway:4000",
};
