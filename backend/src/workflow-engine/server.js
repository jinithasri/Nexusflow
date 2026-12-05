const config = require("./config");
const app = require("./app");
const logger = require("./utils/logger");
const { executionManager } = require("./engine/executionManager");

// Start server
const server = app.listen(config.port, () => {
  console.log(`NexusFlow server running on port ${config.port}`);
});

// Graceful shutdown: stop all running workflows so subscriptions are released.
const shutdown = (signal) => {
  logger.info(`${signal} received, shutting down`);
  executionManager.stopAll();
  server.close(() => process.exit(0));
};
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
