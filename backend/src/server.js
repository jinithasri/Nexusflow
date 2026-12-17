
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
require("dotenv").config();

const { connectDB, closeDB } = require("./config/database");
const telemetryRoutes = require("./routes/telemetryRoutes");
const devicesRoutes = require("./routes/devicesRoutes");

const workflowRoutes = require("./workflow-engine/routes/workflow.routes");
const executionRoutes = require("./workflow-engine/routes/execution.routes");
const eventRoutes = require("./workflow-engine/routes/event.routes");

const { executionManager } = require("./workflow-engine/engine/executionManager");
const {
  startDispatcher,
  stopDispatcher,
} = require("./workflow-engine/services/eventDispatcher.service");
const {
  errorHandler,
  notFoundHandler,
} = require("./workflow-engine/middleware/errorHandler");

const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: "http://localhost:5173",
    methods: ["GET", "POST"],
  },
});
const PORT = process.env.PORT || 5000;

let server;
let isShuttingDown = false;

app.use(cors());
app.use(express.json());

app.use("/api/telemetry", telemetryRoutes);
app.use("/api/devices", devicesRoutes);
app.use("/api/workflows", workflowRoutes);
app.use("/api/executions", executionRoutes);
app.use("/api/events", eventRoutes);

app.get("/", (req, res) => {
  res.json({
    message: "Welcome to NexusFlow API!",
    status: "Running",
    database: "Connected",
  });
});

app.use(notFoundHandler);
app.use(errorHandler);

// Start the application.
async function startServer() {
  try {
    await connectDB();

// Restore previously running workflow executions.
const recovery = await executionManager.recoverRunning();

console.log("Execution recovery completed:", recovery);
// Start durable event delivery after workflow recovery.
await startDispatcher();

server = app.listen(PORT, () => {
  console.log(`NexusFlow server running on http://localhost:${PORT}`);
});
  } catch (error) {
    console.error("Server startup failed:", error.message);
    await closeDB().catch(() => {});
    process.exit(1);
  }
}

// Graceful shutdown.
async function shutdown() {
  if (isShuttingDown) return;

  isShuttingDown = true;

  console.log("Shutting down NexusFlow...");

  try {
    // Stop accepting new HTTP requests.
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    }

    // Stop the event dispatcher before shutting down workflow engines.
await stopDispatcher();

// Stop active workflow engines and flush pending MongoDB writes.
await executionManager.stopAll();

    // Close MongoDB only after execution persistence is complete.
    await closeDB();

    console.log("NexusFlow shutdown completed.");
    process.exit(0);
  } catch (error) {
    console.error("Shutdown failed:", error);
    process.exit(1);
  }
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

startServer();
