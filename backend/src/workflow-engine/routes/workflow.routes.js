const express = require("express");
const router = express.Router();

const workflowController = require("../controllers/workflow.controller");
const { validateWorkflowBody } = require("../middleware/validation");

// Create workflow
router.post("/", validateWorkflowBody, workflowController.createWorkflow);

// Get all workflows
router.get("/", workflowController.getAllWorkflows);

// Get workflow by ID
router.get("/:id", workflowController.getWorkflowById);

// Update workflow
router.put("/:id", validateWorkflowBody, workflowController.updateWorkflow);

// Delete workflow
router.delete("/:id", workflowController.deleteWorkflow);

// Validate workflow
router.post("/:id/validate", workflowController.validateWorkflow);

// Compile workflow
router.post("/:id/compile", workflowController.compileWorkflow);

module.exports = router;
