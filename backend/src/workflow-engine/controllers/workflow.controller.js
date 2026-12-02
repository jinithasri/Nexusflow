
const workflowService = require("../services/workflow.service");
const { sendSuccess } = require("../utils/response");

// Create workflow
const createWorkflow = async (req, res) => {
  const { name, nodes, edges } = req.body;

  const workflow = await workflowService.createWorkflow({
    name,
    nodes,
    edges,
  });

  return sendSuccess(res, workflow, {
    statusCode: 201,
    message: "Workflow created successfully",
  });
};

// Get all workflows
const getAllWorkflows = async (req, res) => {
  const workflows = await workflowService.getAllWorkflows();

  return sendSuccess(res, workflows, {
    meta: { count: workflows.length },
  });
};

// Get workflow by ID
const getWorkflowById = async (req, res) => {
  const workflow = await workflowService.requireWorkflowById(req.params.id);

  return sendSuccess(res, workflow);
};

// Update workflow
const updateWorkflow = async (req, res) => {
  const { name, nodes, edges } = req.body;

  const workflow = await workflowService.updateWorkflow(req.params.id, {
    name,
    nodes,
    edges,
  });

  return sendSuccess(res, workflow, {
    message: "Workflow updated successfully",
  });
};

// Delete workflow
const deleteWorkflow = async (req, res) => {
  await workflowService.deleteWorkflow(req.params.id);

  return sendSuccess(
    res,
    { id: req.params.id },
    { message: "Workflow deleted successfully" }
  );
};

// Validate workflow
const validateWorkflow = async (req, res) => {
  const result = await workflowService.validateWorkflowById(req.params.id);

  return sendSuccess(res, result);
};

// Compile workflow
const compileWorkflow = async (req, res) => {
  const plan = await workflowService.compileWorkflowById(req.params.id);

  return sendSuccess(res, plan, {
    message: "Workflow compiled successfully",
  });
};

module.exports = {
  createWorkflow,
  getAllWorkflows,
  getWorkflowById,
  updateWorkflow,
  deleteWorkflow,
  validateWorkflow,
  compileWorkflow,
};
