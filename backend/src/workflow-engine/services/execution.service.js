const { executionManager } = require("../engine/executionManager");
const { eventBus } = require("../events/eventBus");
const workflowService = require("./workflow.service");

const startExecution = (workflowId) => executionManager.start(workflowService.requireWorkflowById(workflowId));
const stopExecution = (id) => executionManager.stop(id);
const getExecution = (id) => executionManager.get(id);
const listExecutions = (filter) => executionManager.list(filter);
const getExecutionLogs = (id, options) => executionManager.getLogs(id, options);

// Single entry point for incoming events (telemetry or manual testing).
const publishEvent = ({ type, data, source }) => {
  const event = { type, data, source: source || "api", timestamp: new Date().toISOString() };
  eventBus.publish(event);
  return { event, listeners: eventBus.subscriberCount };
};

module.exports = { startExecution, stopExecution, getExecution, listExecutions, getExecutionLogs, publishEvent };
