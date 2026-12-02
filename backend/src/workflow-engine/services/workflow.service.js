
const { workflowRepository } = require("../repositories/workflow.repository");
const { executionManager } = require("../engine/executionManager");
const { validateWorkflow } = require("../compiler/workflowValidator");
const { compile } = require("../compiler/ruleCompiler");
const { notFound, conflict } = require("../utils/errors");

// Create a new workflow
const createWorkflow = async (workflowData) => {
  return await workflowRepository.create(workflowData);
};

// Get all workflows
const getAllWorkflows = async () => {
  return await workflowRepository.findAll();
};

// Get workflow by ID
const getWorkflowById = async (id) => {
  return await workflowRepository.findById(id);
};

// Find workflow or throw a 404 error
const requireWorkflowById = async (id) => {
  const workflow = await workflowRepository.findById(id);

  if (!workflow) {
    throw notFound("Workflow", id);
  }

  return workflow;
};

// Update workflow
const updateWorkflow = async (id, { name, nodes, edges }) => {
  await requireWorkflowById(id);

  return await workflowRepository.update(id, {
    name,
    nodes,
    edges,
    updatedAt: new Date().toISOString(),
  });
};

// Delete workflow
const deleteWorkflow = async (id) => {
  await requireWorkflowById(id);

  if (executionManager.hasRunningForWorkflow(id)) {
    throw conflict(
      "WORKFLOW_HAS_RUNNING_EXECUTIONS",
      "Stop the running executions of this workflow before deleting it"
    );
  }

  await workflowRepository.delete(id);
};

// Validate workflow
const validateWorkflowById = async (id) => {
  const workflow = await requireWorkflowById(id);

  return {
    workflowId: id,
    ...validateWorkflow(workflow),
  };
};

// Compile workflow
const compileWorkflowById = async (id) => {
  const workflow = await requireWorkflowById(id);

  return compile(workflow);
};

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
