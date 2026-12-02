const express = require("express");
const router = express.Router();

const executionController = require("../controllers/execution.controller");
const { validateStartExecutionBody } = require("../middleware/validation");

router.post("/", validateStartExecutionBody, executionController.startExecution);
router.get("/", executionController.listExecutions);
router.get("/:id", executionController.getExecution);
router.post("/:id/stop", executionController.stopExecution);
router.get("/:id/logs", executionController.getExecutionLogs);

module.exports = router;
