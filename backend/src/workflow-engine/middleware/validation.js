const { badRequest } = require("../utils/errors");

// REQUEST-SHAPE validation only ("is this the right kind of JSON?").
// Deep workflow validation (operators, graph...) lives in compiler/workflowValidator
// and runs on /validate, /compile and when starting an execution. Saving is allowed
// for half-finished canvases, because users save drafts while building.

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === "string" && v.trim() !== "";

function validateWorkflowBody(req, res, next) {
  const body = req.body ?? {};
  const details = [];
  if (!isNonEmptyString(body.name)) details.push({ field: "name", message: "name must be a non-empty string" });
  if (!Array.isArray(body.nodes)) details.push({ field: "nodes", message: "nodes must be an array" });
  if (!Array.isArray(body.edges)) details.push({ field: "edges", message: "edges must be an array" });
  if (details.length) return next(badRequest("Name, nodes and edges are required", details));
  next();
}

function validateStartExecutionBody(req, res, next) {
  if (!isNonEmptyString(req.body?.workflowId)) {
    return next(badRequest("workflowId is required", [{ field: "workflowId", message: "workflowId must be a non-empty string" }]));
  }
  next();
}

function validateEventBody(req, res, next) {
  const body = req.body ?? {};
  const details = [];
  if (!isNonEmptyString(body.type)) details.push({ field: "type", message: "type must be a non-empty string" });
  if (!isPlainObject(body.data)) details.push({ field: "data", message: "data must be an object" });
  if (details.length) return next(badRequest("Event needs a type and a data object", details));
  next();
}

module.exports = { validateWorkflowBody, validateStartExecutionBody, validateEventBody };
