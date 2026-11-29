const { workflowRepository } = require("../repositories/workflow.repository");
const { executionManager } = require("../engine/executionManager");
const { validateWorkflow } = require("../compiler/workflowValidator");
const { compile } = require("../compiler/ruleCompiler");
const { notFound, conflict } = require("../utils/errors");

// Create a new workflow  (same name/behaviour as before; storage moved to a repository)
const createWorkflow = (workflowData) => workflowRepository.create(workflowData);

// Get all workflows
const getAllWorkflows = () => workflowRepository.findAll();

// Get workflow by ID (returns undefined when missing, as before)
const getWorkflowById = (id) => workflowRepository.findById(id);

// Same lookup, but throws a 404 AppError: used by the newer endpoints
const requireWorkflowById = (id) => {
  const workflow = workflowRepository.findById(id);
  if (!workflow) throw notFound("Workflow", id);
  return workflow;
};

// PUT = replace name, nodes and edges. Running executions are NOT affected:
// they run the plan that was compiled when they started.
const updateWorkflow = (id, { name, nodes, edges }) => {
  requireWorkflowById(id);
  return workflowRepository.update(id, { name, nodes, edges, updatedAt: new Date().toISOString() });
};

const deleteWorkflow = (id) => {
  requireWorkflowById(id);
  if (executionManager.hasRunningForWorkflow(id)) {
    throw conflict("WORKFLOW_HAS_RUNNING_EXECUTIONS", "Stop the running executions of this workflow before deleting it");
  }
  workflowRepository.delete(id);
};

// Always returns a report (HTTP 200); `valid` says whether the workflow passed.
const validateWorkflowById = (id) => {
  const workflow = requireWorkflowById(id);
  return { workflowId: id, ...validateWorkflow(workflow) };
};

// Throws CompilationError (HTTP 422) when invalid; otherwise returns the plan.
const compileWorkflowById = (id) => compile(requireWorkflowById(id));

module.exports = {
  createWorkflow,
  getAllWorkflows,
  getWorkflowById,
  requireWorkflowById,
  updateWorkflow,
  deleteWorkflow,
  validateWorkflowById,
  compileWorkflowById,
};
