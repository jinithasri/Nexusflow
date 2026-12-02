// AppError = an error we EXPECT and know how to describe to the client.
// The central errorHandler turns it into a JSON response with the right HTTP code.
class AppError extends Error {
  constructor(statusCode, code, message, details) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

const badRequest = (message, details) => new AppError(400, "VALIDATION_ERROR", message, details);
const notFound = (what, id) => new AppError(404, "NOT_FOUND", `${what} not found: ${id}`);
const conflict = (code, message) => new AppError(409, code, message);

// Thrown by the rule compiler when a workflow fails validation (HTTP 422:
// the JSON is well-formed, but the workflow it describes makes no sense).
class CompilationError extends AppError {
  constructor(errors) {
    super(422, "COMPILATION_FAILED", `Workflow is invalid: ${errors.length} problem(s) found`, errors);
    this.name = "CompilationError";
  }
}

module.exports = { AppError, CompilationError, badRequest, notFound, conflict };
