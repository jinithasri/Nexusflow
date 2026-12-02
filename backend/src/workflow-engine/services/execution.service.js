
const { executionManager } = require("../engine/executionManager");
const { eventBus } = require("../events/eventBus");
const workflowService = require("./workflow.service");

// Start execution
const startExecution = async (workflowId) => {
  const workflow = await workflowService.requireWorkflowById(workflowId);
  return await executionManager.start(workflow);
};

// Stop execution
const stopExecution = async (id) => {
  return await executionManager.stop(id);
};

// Get execution
const getExecution = async (id) => {
  return await executionManager.get(id);
};

// List executions
const listExecutions = async (filter) => {
  return await executionManager.list(filter);
};

// Get execution logs
const getExecutionLogs = async (id, options) => {
  return await executionManager.getLogs(id, options);
};

// Publish incoming events without waiting for workflow processing.
const publishEvent = ({ type, data, source }) => {
  const event = {
    type,
    data,
    source: source || "api",
    timestamp: new Date().toISOString(),
  };

  eventBus.publish(event);

  return {
    event,
    listeners: eventBus.subscriberCount,
  };
};

module.exports = {
  startExecution,
  stopExecution,
  getExecution,
  listExecutions,
  getExecutionLogs,
  publishEvent,
};
