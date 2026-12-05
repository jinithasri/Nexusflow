
const executionService = require("../services/execution.service");
const { sendSuccess } = require("../utils/response");
const { badRequest } = require("../utils/errors");
const { EXECUTION_STATUS, LOG_LEVELS } = require("../config/constants");

const startExecution = async (req, res) => {
  const execution = await executionService.startExecution(req.body.workflowId);

  return sendSuccess(res, execution, {
    statusCode: 201,
    message: "Execution started",
  });
};

const stopExecution = async (req, res) => {
  const execution = await executionService.stopExecution(req.params.id);

  return sendSuccess(res, execution, {
    message: "Execution stopped",
  });
};

const getExecution = async (req, res) => {
  const execution = await executionService.getExecution(req.params.id);
  return sendSuccess(res, execution);
};

const listExecutions = async (req, res) => {
  const { status } = req.query;

  if (status !== undefined && !Object.values(EXECUTION_STATUS).includes(status)) {
    throw badRequest(
      `status must be one of: ${Object.values(EXECUTION_STATUS).join(", ")}`
    );
  }

  const executions = await executionService.listExecutions({
    workflowId: req.query.workflowId,
    status: req.query.status,
  });

  return sendSuccess(res, executions, {
    meta: { count: executions.length },
  });
};

const getExecutionLogs = async (req, res) => {
  const { level } = req.query;

  if (level !== undefined && !LOG_LEVELS.includes(level)) {
    throw badRequest(`level must be one of: ${LOG_LEVELS.join(", ")}`);
  }

  let limit;

  if (req.query.limit !== undefined) {
    limit = Number(req.query.limit);

    if (!Number.isInteger(limit) || limit < 1) {
      throw badRequest("limit must be a positive integer");
    }
  }

  const logs = await executionService.getExecutionLogs(req.params.id, {
    level: req.query.level,
    limit,
  });

  return sendSuccess(res, logs, {
    meta: { count: logs.length },
  });
};

module.exports = {
  startExecution,
  stopExecution,
  getExecution,
  listExecutions,
  getExecutionLogs,
};
