const { AppError } = require("../utils/errors");
const logger = require("../utils/logger");

// Unknown route -> 404 JSON (instead of Express's default HTML page)
const notFoundHandler = (req, res) => {
  res.status(404).json({ status: "error", code: "ROUTE_NOT_FOUND", message: `Route not found: ${req.method} ${req.originalUrl}` });
};

// Central error handler: EVERY thrown error ends up here, so the server never crashes
// on a bad request and the client always gets the same JSON shape.
// Express recognises it as an error handler because it has FOUR parameters.
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);

  if (err instanceof AppError) {
    const body = { status: "error", code: err.code, message: err.message };
    if (err.details !== undefined) body.details = err.details;
    return res.status(err.statusCode).json(body);
  }
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ status: "error", code: "INVALID_JSON", message: "Request body is not valid JSON" });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ status: "error", code: "PAYLOAD_TOO_LARGE", message: "Request body is too large" });
  }

  logger.error(`Unhandled error on ${req.method} ${req.originalUrl}: ${err.stack || err.message}`);
  return res.status(500).json({ status: "error", code: "INTERNAL_ERROR", message: "Internal server error" });
};

module.exports = { errorHandler, notFoundHandler };
