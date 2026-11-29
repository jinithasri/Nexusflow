const { NODE_TYPES, NODE_TYPE_VALUES, SUPPORTED_ACTIONS, BRANCH, ALLOWED_DATA_KEYS, RESERVED_NODE_IDS } = require("../config/constants");
const { normalizeOperator, isNumericOperator, toNumber } = require("./conditionEvaluator");

/**
 * WORKFLOW VALIDATOR: answers "is this graph something we can compile?"
 * It never throws and never executes anything; it just collects problems.
 *
 * Returns { valid, errors: [{code, message, nodeId?, edgeId?}], warnings: [...] }
 *
 * Rules:  nodes -> valid type & config | edges -> real endpoints, sensible direction
 *         graph -> >=1 trigger, >=1 action, no cycles, everything reachable from a trigger
 */

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === "string" && v.trim() !== "";

/**
 * Which branch of its source node an edge belongs to.
 * TENTATIVE CONTRACT (confirm with Bharath): a condition node may expose two handles whose
 * ids are "true" and "false". No sourceHandle at all means the "true" branch.
 */
function getBranch(edge, sourceType) {
  if (sourceType !== NODE_TYPES.CONDITION) return BRANCH.ALWAYS;
  const handle = typeof edge.sourceHandle === "string" ? edge.sourceHandle.toLowerCase() : null;
  return handle === "false" ? BRANCH.FALSE : BRANCH.TRUE;
}

function validateWorkflow(workflow) {
  const errors = [];
  const warnings = [];
  const addError = (code, message, extra = {}) => errors.push({ code, message, ...extra });
  const addWarning = (code, message, extra = {}) => warnings.push({ code, message, ...extra });
  const result = () => ({ valid: errors.length === 0, errors, warnings });

  // ---- 1. Basic shape -----------------------------------------------------
  if (!isPlainObject(workflow)) {
    addError("INVALID_WORKFLOW", "Workflow must be an object");
    return result();
  }
  if (!isNonEmptyString(workflow.name)) addError("MISSING_NAME", "Workflow name is required");
  if (!Array.isArray(workflow.nodes) || workflow.nodes.length === 0) {
    addError("NO_NODES", "Workflow must contain at least one node");
    return result();
  }
  if (!Array.isArray(workflow.edges)) {
    addError("INVALID_EDGES", "Workflow edges must be an array");
    return result();
  }

  // ---- 2. Nodes -----------------------------------------------------------
  const nodeMap = new Map(); // id -> node (only nodes with a usable id and type)
  workflow.nodes.forEach((node, index) => {
    if (!isPlainObject(node)) {
      addError("INVALID_NODE", `Node at index ${index} must be an object`);
      return;
    }
    if (!isNonEmptyString(node.id)) {
      addError("INVALID_NODE_ID", `Node at index ${index} needs a non-empty string id`);
      return;
    }
    if (RESERVED_NODE_IDS.includes(node.id)) {
      addError("INVALID_NODE_ID", `Node id "${node.id}" is reserved and cannot be used`, { nodeId: node.id });
      return;
    }
    if (nodeMap.has(node.id)) {
      addError("DUPLICATE_NODE_ID", `Duplicate node id "${node.id}"`, { nodeId: node.id });
      return;
    }
    if (!NODE_TYPE_VALUES.includes(node.type)) {
      addError(
        "INVALID_NODE_TYPE",
        `Node "${node.id}" has invalid type "${node.type}" (expected: ${NODE_TYPE_VALUES.join(", ")})`,
        { nodeId: node.id }
      );
      return;
    }
    nodeMap.set(node.id, node);
    validateNodeConfig(node, addError, addWarning);
  });

  // ---- 3. Edges -----------------------------------------------------------
  const validEdges = []; // edges whose endpoints both exist
  const seenEdges = new Set();
  workflow.edges.forEach((edge, index) => {
    const label = isPlainObject(edge) && edge.id ? edge.id : `index ${index}`;
    if (!isPlainObject(edge) || !isNonEmptyString(edge.source) || !isNonEmptyString(edge.target)) {
      addError("INVALID_EDGE", `Edge ${label} needs string "source" and "target"`, { edgeId: label });
      return;
    }
    const source = nodeMap.get(edge.source);
    const target = nodeMap.get(edge.target);
    if (!nodeMap.has(edge.source)) {
      addError("EDGE_UNKNOWN_SOURCE", `Edge ${label} references unknown source node "${edge.source}"`, { edgeId: label });
    }
    if (!nodeMap.has(edge.target)) {
      addError("EDGE_UNKNOWN_TARGET", `Edge ${label} references unknown target node "${edge.target}"`, { edgeId: label });
    }
    if (!source || !target) return;

    if (edge.source === edge.target) {
      addError("SELF_LOOP", `Edge ${label} connects node "${edge.source}" to itself`, { edgeId: label });
      return;
    }
    if (target.type === NODE_TYPES.TRIGGER) {
      addError("TRIGGER_HAS_INCOMING", `Edge ${label} points INTO trigger "${target.id}"; triggers can only start a flow`, { edgeId: label });
      return;
    }
    if (source.type === NODE_TYPES.ACTION) {
      addError("ACTION_HAS_OUTGOING", `Edge ${label} leaves action "${source.id}"; actions must be the end of a flow`, { edgeId: label });
      return;
    }
    if (
      source.type === NODE_TYPES.CONDITION &&
      edge.sourceHandle != null &&
      !["true", "false"].includes(String(edge.sourceHandle).toLowerCase())
    ) {
      addWarning("UNKNOWN_SOURCE_HANDLE", `Edge ${label} has sourceHandle "${edge.sourceHandle}"; treated as the "true" branch`, { edgeId: label });
    }
    const edgeKey = `${edge.source}|${edge.target}|${getBranch(edge, source.type)}`;
    if (seenEdges.has(edgeKey)) {
      addWarning("DUPLICATE_EDGE", `Edge ${label} duplicates an earlier edge from "${edge.source}" to "${edge.target}"`, { edgeId: label });
    }
    seenEdges.add(edgeKey);
    validEdges.push(edge);
  });

  // ---- 4. Graph-level rules ----------------------------------------------
  const nodes = [...nodeMap.values()];
  const triggers = nodes.filter((n) => n.type === NODE_TYPES.TRIGGER);
  const actions = nodes.filter((n) => n.type === NODE_TYPES.ACTION);
  if (triggers.length === 0) addError("MISSING_TRIGGER", "Workflow needs at least one trigger node");
  if (actions.length === 0) addError("MISSING_ACTION", "Workflow needs at least one action node");

  const outgoing = new Map(nodes.map((n) => [n.id, []]));
  const indegree = new Map(nodes.map((n) => [n.id, 0]));
  for (const edge of validEdges) {
    outgoing.get(edge.source).push(edge.target);
    indegree.set(edge.target, indegree.get(edge.target) + 1);
  }

  // Cycle detection with Kahn's algorithm: repeatedly remove nodes with no
  // incoming edges. If some nodes can never be removed, they sit on a cycle.
  const queue = [...indegree.entries()].filter(([, d]) => d === 0).map(([id]) => id);
  const remaining = new Map(indegree);
  let processed = 0;
  while (queue.length) {
    const id = queue.shift();
    processed += 1;
    for (const next of outgoing.get(id)) {
      remaining.set(next, remaining.get(next) - 1);
      if (remaining.get(next) === 0) queue.push(next);
    }
  }
  if (processed < nodes.length) {
    const stuck = [...remaining.entries()].filter(([, d]) => d > 0).map(([id]) => id);
    addError("CYCLE_DETECTED", `Workflow contains a cycle involving: ${stuck.join(", ")}`, { nodeIds: stuck });
  }

  // Reachability: everything must be reachable from some trigger.
  const reachable = new Set();
  const stack = triggers.map((t) => t.id);
  while (stack.length) {
    const id = stack.pop();
    if (reachable.has(id)) continue;
    reachable.add(id);
    stack.push(...outgoing.get(id));
  }
  for (const node of nodes) {
    if (node.type === NODE_TYPES.TRIGGER && outgoing.get(node.id).length === 0) {
      addError("TRIGGER_NOT_CONNECTED", `Trigger "${node.id}" is not connected to anything`, { nodeId: node.id });
    } else if (node.type !== NODE_TYPES.TRIGGER && !reachable.has(node.id)) {
      addError("DISCONNECTED_NODE", `Node "${node.id}" is not connected to any trigger`, { nodeId: node.id });
    }
    if (node.type === NODE_TYPES.CONDITION && reachable.has(node.id) && outgoing.get(node.id).length === 0) {
      addWarning("DEAD_END_CONDITION", `Condition "${node.id}" has no outgoing edges, so it has no effect`, { nodeId: node.id });
    }
  }

  return result();
}

// Per-type configuration rules for node.data
function validateNodeConfig(node, addError, addWarning) {
  const data = node.data === undefined ? {} : node.data;
  if (!isPlainObject(data)) {
    addError("INVALID_NODE_DATA", `Node "${node.id}" data must be an object`, { nodeId: node.id });
    return;
  }

  const unknownKeys = Object.keys(data).filter((key) => !ALLOWED_DATA_KEYS[node.type].includes(key));
  if (unknownKeys.length) {
    addWarning(
      "UNKNOWN_NODE_DATA_KEY",
      `Node "${node.id}" has data keys the backend does not support and will ignore: ${unknownKeys.join(", ")}`,
      { nodeId: node.id, keys: unknownKeys }
    );
  }

  if (node.type === NODE_TYPES.TRIGGER) {
    if (!isNonEmptyString(data.event)) {
      addError("INVALID_TRIGGER_CONFIG", `Trigger "${node.id}" needs data.event (e.g. "sensor_data")`, { nodeId: node.id });
    }
    if (data.debounceMs !== undefined && !(Number.isFinite(data.debounceMs) && data.debounceMs >= 0 && data.debounceMs <= 60000)) {
      addError("INVALID_TRIGGER_CONFIG", `Trigger "${node.id}" debounceMs must be a number between 0 and 60000`, { nodeId: node.id });
    }
    if (data.distinctField !== undefined && !isNonEmptyString(data.distinctField)) {
      addError("INVALID_TRIGGER_CONFIG", `Trigger "${node.id}" distinctField must be a non-empty string`, { nodeId: node.id });
    }
  }

  if (node.type === NODE_TYPES.CONDITION) {
    if (!isNonEmptyString(data.field)) {
      addError("INVALID_CONDITION_CONFIG", `Condition "${node.id}" needs data.field`, { nodeId: node.id });
    }
    const operator = normalizeOperator(data.operator);
    if (!operator) {
      addError("INVALID_OPERATOR", `Condition "${node.id}" has unsupported operator "${data.operator}"`, { nodeId: node.id });
    } else if (operator !== "exists") {
      if (data.value === undefined) {
        addError("INVALID_CONDITION_CONFIG", `Condition "${node.id}" needs data.value`, { nodeId: node.id });
      } else if (isNumericOperator(operator) && Number.isNaN(toNumber(data.value))) {
        addError("INVALID_CONDITION_VALUE", `Condition "${node.id}" uses "${operator}" so data.value must be a number`, { nodeId: node.id });
      }
    }
  }

  if (node.type === NODE_TYPES.ACTION) {
    if (!SUPPORTED_ACTIONS.includes(data.action)) {
      addError(
        "UNSUPPORTED_ACTION",
        `Action "${node.id}" has unsupported action "${data.action}" (supported: ${SUPPORTED_ACTIONS.join(", ")})`,
        { nodeId: node.id }
      );
    }
    if (data.params !== undefined && !isPlainObject(data.params)) {
      addError("INVALID_ACTION_CONFIG", `Action "${node.id}" params must be an object`, { nodeId: node.id });
    }
  }
}

module.exports = { validateWorkflow, getBranch };
