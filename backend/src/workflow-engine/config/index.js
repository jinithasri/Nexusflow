require("dotenv").config({ quiet: true });

module.exports = {
  port: Number(process.env.PORT) || 5000,
  env: process.env.NODE_ENV || "development",
  maxLogsPerExecution: Number(process.env.MAX_LOGS_PER_EXECUTION) || 1000,
};
