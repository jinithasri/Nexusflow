const workflowService = require("../services/workflow.service");
const { sendSuccess } = require("../utils/response");

// Controllers only translate HTTP <-> service calls. Errors thrown here (or in services)
// are caught by Express 5 and forwarded to the central errorHandler automatically.

// Create workflow
const createWorkflow = (req, res) => {
  const { name, nodes, edges } = req.body;
  const workflow = workflowService.createWorkflow({ name, nodes, edges });
  return sendSuccess(res, workflow, { statusCode: 201, message: "Workflow created successfully" });
};

// Get all workflows
const getAllWorkflows = (req, res) => {
  const workflows = workflowService.getAllWorkflows();
  return sendSuccess(res, workflows, { meta: { count: workflows.length } });
};

// Get workflow by ID
const getWorkflowById = (req, res) => sendSuccess(res, workflowService.requireWorkflowById(req.params.id));

// Update workflow
const updateWorkflow = (req, res) => {
  const { name, nodes, edges } = req.body;
  const workflow = workflowService.updateWorkflow(req.params.id, { name, nodes, edges });
  return sendSuccess(res, workflow, { message: "Workflow updated successfully" });
};

// Delete workflow
const deleteWorkflow = (req, res) => {
  workflowService.deleteWorkflow(req.params.id);
  return sendSuccess(res, { id: req.params.id }, { message: "Workflow deleted successfully" });
};

// Validate workflow (always 200; read data.valid)
const validateWorkflow = (req, res) => sendSuccess(res, workflowService.validateWorkflowById(req.params.id));

// Compile workflow (422 if invalid)
const compileWorkflow = (req, res) =>
  sendSuccess(res, workflowService.compileWorkflowById(req.params.id), { message: "Workflow compiled successfully" });

module.exports = {
  createWorkflow,
  getAllWorkflows,
  getWorkflowById,
  updateWorkflow,
  deleteWorkflow,
  validateWorkflow,
  compileWorkflow,
};
