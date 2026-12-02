// Single source of truth for values shared by the compiler, engine and API.
// Keeping them here stops the compiler and engine from importing each other.

const NODE_TYPES = Object.freeze({
  TRIGGER: "trigger",
  CONDITION: "condition",
  ACTION: "action",
});

const NODE_TYPE_VALUES = Object.values(NODE_TYPES);

// Canonical operators the condition evaluator understands.
// "==" / "!=" are LOOSE (numeric strings compare as numbers); "===" / "!==" are STRICT (no coercion).
const OPERATORS = Object.freeze([">", ">=", "<", "<=", "==", "===", "!=", "!==", "contains", "exists"]);

// Friendly aliases, in case the frontend dropdown sends words instead of symbols.
const OPERATOR_ALIASES = Object.freeze({
  gt: ">",
  gte: ">=",
  lt: "<",
  lte: "<=",
  eq: "==",
  neq: "!=",
});

// Actions the ActionHandler can run. Add a name here AND register a handler.
const SUPPORTED_ACTIONS = Object.freeze(["send_alert", "log_event", "update_result"]);

const EXECUTION_STATUS = Object.freeze({
  CREATED: "CREATED",
  COMPILED: "COMPILED",
  RUNNING: "RUNNING",
  COMPLETED: "COMPLETED",
  FAILED: "FAILED",
  STOPPED: "STOPPED",
});

const TERMINAL_STATUSES = Object.freeze([
  EXECUTION_STATUS.COMPLETED,
  EXECUTION_STATUS.FAILED,
  EXECUTION_STATUS.STOPPED,
]);

// Which outgoing edges of a node are followed.
const BRANCH = Object.freeze({ ALWAYS: "always", TRUE: "true", FALSE: "false" });

// Result of evaluating a single condition against one event.
const CONDITION_OUTCOME = Object.freeze({
  MATCHED: "MATCHED",
  NOT_MATCHED: "NOT_MATCHED",
  INVALID_DATA: "INVALID_DATA",
});

// node.data keys each node type understands. Anything else is reported as a warning
// (never silently ignored). "label" is allowed because React Flow UIs commonly store one.
const ALLOWED_DATA_KEYS = Object.freeze({
  trigger: ["event", "debounceMs", "distinctField", "label"],
  condition: ["field", "operator", "value", "label"],
  action: ["action", "params", "label"],
});

// Node ids that would corrupt plain-object lookups (plan.nodes[id] = ... on "__proto__" rewrites the prototype).
const RESERVED_NODE_IDS = Object.freeze(["__proto__"]);

const LOG_LEVELS = Object.freeze(["debug", "info", "warn", "error"]);

module.exports = {
  ALLOWED_DATA_KEYS,
  RESERVED_NODE_IDS,
  LOG_LEVELS,
  NODE_TYPES,
  NODE_TYPE_VALUES,
  OPERATORS,
  OPERATOR_ALIASES,
  SUPPORTED_ACTIONS,
  EXECUTION_STATUS,
  TERMINAL_STATUSES,
  BRANCH,
  CONDITION_OUTCOME,
};
