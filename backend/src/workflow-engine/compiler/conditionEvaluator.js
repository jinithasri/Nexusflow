const { OPERATORS, OPERATOR_ALIASES, CONDITION_OUTCOME } = require("../config/constants");

/**
 * SAFE CONDITION EVALUATOR  (no eval(), no new Function(), no user code).
 *
 * A condition is DATA:  { field: "temperature", operator: ">", value: 40 }
 * We look the operator up in a fixed table of our own functions. Whatever the
 * user types can only ever select one of those functions, never run code.
 */

// Blocking these keys stops "field": "__proto__.polluted"-style tricks.
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

// Reads "sensor.temp" from { sensor: { temp: 45 } } without ever touching the prototype chain.
function getPath(obj, path) {
  let current = obj;
  for (const key of String(path).split(".")) {
    if (FORBIDDEN_KEYS.has(key)) return { found: false };
    if (current === null || typeof current !== "object") return { found: false };
    if (!Object.prototype.hasOwnProperty.call(current, key)) return { found: false };
    current = current[key];
  }
  return { found: true, value: current };
}

// Strict numeric conversion: numbers and numeric strings ("45") only.
function toNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  if (typeof value === "string" && value.trim() !== "") return Number(value);
  return NaN;
}

function normalizeOperator(operator) {
  if (OPERATORS.includes(operator)) return operator;
  return OPERATOR_ALIASES[operator] ?? null;
}

const NUMERIC_OPERATORS = new Set([">", ">=", "<", "<="]);
const isNumericOperator = (operator) => NUMERIC_OPERATORS.has(normalizeOperator(operator));

// The lookup table: operator -> pure comparison function.
const COMPARATORS = {
  ">": (a, b) => a > b,
  ">=": (a, b) => a >= b,
  "<": (a, b) => a < b,
  "<=": (a, b) => a <= b,
};

/**
 * @returns {{ outcome: "MATCHED"|"NOT_MATCHED"|"INVALID_DATA", actual?: any, reason?: string }}
 *
 * INVALID_DATA means "the event doesn't contain usable data for this check"
 * (field missing, or "hot" where a number was expected). It is NOT an error and
 * it is NOT the same as NOT_MATCHED, so a broken sensor can't trigger "else" branches.
 */
function evaluateCondition(condition, data) {
  const operator = normalizeOperator(condition.operator);
  if (!operator) throw new Error(`Unsupported operator: ${condition.operator}`);

  const { found, value: actual } = getPath(data, condition.field);
  const expected = condition.value;

  if (operator === "exists") {
    const exists = found && actual !== null && actual !== undefined;
    return { outcome: exists ? CONDITION_OUTCOME.MATCHED : CONDITION_OUTCOME.NOT_MATCHED, actual };
  }

  if (!found) {
    return {
      outcome: CONDITION_OUTCOME.INVALID_DATA,
      reason: `Field "${condition.field}" is missing from event data`,
    };
  }

  if (NUMERIC_OPERATORS.has(operator)) {
    const a = toNumber(actual);
    const b = toNumber(expected);
    if (Number.isNaN(a) || Number.isNaN(b)) {
      return {
        outcome: CONDITION_OUTCOME.INVALID_DATA,
        actual,
        reason: `Field "${condition.field}" is not numeric`,
      };
    }
    return { outcome: COMPARATORS[operator](a, b) ? CONDITION_OUTCOME.MATCHED : CONDITION_OUTCOME.NOT_MATCHED, actual };
  }

  // STRICT equality: same type and value, no coercion ("40" === 40 is false).
  if (operator === "===" || operator === "!==") {
    const equal = actual === expected;
    const matched = operator === "===" ? equal : !equal;
    return { outcome: matched ? CONDITION_OUTCOME.MATCHED : CONDITION_OUTCOME.NOT_MATCHED, actual };
  }

  // LOOSE equality: two numeric-looking values compare as numbers, anything else must be identical.
  if (operator === "==" || operator === "!=") {
    const a = toNumber(actual);
    const b = toNumber(expected);
    const equal = !Number.isNaN(a) && !Number.isNaN(b) ? a === b : actual === expected;
    const matched = operator === "==" ? equal : !equal;
    return { outcome: matched ? CONDITION_OUTCOME.MATCHED : CONDITION_OUTCOME.NOT_MATCHED, actual };
  }

  if (operator === "contains") {
    if (typeof actual === "string") {
      const matched = actual.includes(String(expected));
      return { outcome: matched ? CONDITION_OUTCOME.MATCHED : CONDITION_OUTCOME.NOT_MATCHED, actual };
    }
    if (Array.isArray(actual)) {
      return { outcome: actual.includes(expected) ? CONDITION_OUTCOME.MATCHED : CONDITION_OUTCOME.NOT_MATCHED, actual };
    }
    return {
      outcome: CONDITION_OUTCOME.INVALID_DATA,
      actual,
      reason: `Field "${condition.field}" is not a string or array`,
    };
  }

  /* istanbul ignore next */ // unreachable: normalizeOperator guarantees a known operator
  throw new Error(`Unhandled operator: ${operator}`);
}

module.exports = { evaluateCondition, getPath, toNumber, normalizeOperator, isNumericOperator };
