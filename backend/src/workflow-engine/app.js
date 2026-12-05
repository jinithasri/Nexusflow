const express = require("express");
const cors = require("cors");

const workflowRoutes = require("./routes/workflow.routes");
const executionRoutes = require("./routes/execution.routes");
const eventRoutes = require("./routes/event.routes");
const { errorHandler, notFoundHandler } = require("./middleware/errorHandler");

// The Express app WITHOUT listen(), so tests can import it. server.js starts it.
const app = express();

// Middleware
app.use(cors());
app.use(express.json({ limit: "1mb" }));

// Health check API
app.get("/health", (req, res) => {
  res.status(200).json({
    status: "success",
    message: "NexusFlow backend is running!",
  });
});

app.use("/api/workflows", workflowRoutes);
app.use("/api/executions", executionRoutes);
app.use("/api/events", eventRoutes);

// These two MUST come last
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
