const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
  validateWorkflow,
} = require("../src/workflow-engine/compiler/workflowValidator");

function validWorkflow() {
  return {
    name: "Test Workflow",
    nodes: [
      {
        id: "trigger-1",
        type: "trigger",
        data: { event: "sensor_data" },
      },
      {
        id: "condition-1",
        type: "condition",
        data: {
          field: "temperature",
          operator: ">",
          value: 75,
        },
      },
      {
        id: "action-1",
        type: "action",
        data: {
          action: "send_alert",
          params: { message: "Critical temperature" },
        },
      },
    ],
    edges: [
      { id: "edge-1", source: "trigger-1", target: "condition-1" },
      { id: "edge-2", source: "condition-1", target: "action-1" },
    ],
  };
}

test("accepts a valid workflow", () => {
  const result = validateWorkflow(validWorkflow());
  assert.equal(result.valid, true);
  assert.equal(result.errors.length, 0);
});

test("rejects an empty workflow name", () => {
  const workflow = validWorkflow();
  workflow.name = "";

  const result = validateWorkflow(workflow);

  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.code === "MISSING_NAME"));
});

test("rejects invalid node types", () => {
  const workflow = validWorkflow();
  workflow.nodes[0].type = "sensor_data";

  const result = validateWorkflow(workflow);

  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.code === "INVALID_NODE_TYPE"));
});

test("rejects missing trigger event", () => {
  const workflow = validWorkflow();
  workflow.nodes[0].data.event = "";

  const result = validateWorkflow(workflow);

  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.code === "INVALID_TRIGGER_CONFIG"));
});

test("rejects unsupported condition operators", () => {
  const workflow = validWorkflow();
  workflow.nodes[1].data.operator = "approximately";

  const result = validateWorkflow(workflow);

  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.code === "INVALID_OPERATOR"));
});

test("rejects unsupported actions", () => {
  const workflow = validWorkflow();
  workflow.nodes[2].data.action = "send_email";

  const result = validateWorkflow(workflow);

  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.code === "UNSUPPORTED_ACTION"));
});

test("rejects edges with unknown targets", () => {
  const workflow = validWorkflow();
  workflow.edges[1].target = "missing-node";

  const result = validateWorkflow(workflow);

  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.code === "EDGE_UNKNOWN_TARGET"));
});

test("rejects workflows without a trigger", () => {
  const workflow = validWorkflow();
  workflow.nodes = workflow.nodes.filter(n => n.type !== "trigger");
  workflow.edges = [];

  const result = validateWorkflow(workflow);

  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.code === "MISSING_TRIGGER"));
});

test("rejects workflows without an action", () => {
  const workflow = validWorkflow();
  workflow.nodes = workflow.nodes.filter(n => n.type !== "action");
  workflow.edges = [];

  const result = validateWorkflow(workflow);

  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.code === "MISSING_ACTION"));
});

test("rejects duplicate node IDs", () => {
  const workflow = validWorkflow();
  workflow.nodes.push({
    id: "trigger-1",
    type: "trigger",
    data: { event: "another_event" },
  });

  const result = validateWorkflow(workflow);

  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.code === "DUPLICATE_NODE_ID"));
});

test("rejects cycles", () => {
  const workflow = validWorkflow();

  workflow.nodes.push({
    id: "condition-2",
    type: "condition",
    data: { field: "humidity", operator: ">", value: 50 },
  });

  workflow.edges.push(
    { id: "edge-3", source: "condition-1", target: "condition-2" },
    { id: "edge-4", source: "condition-2", target: "condition-1" }
  );

  const result = validateWorkflow(workflow);

  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.code === "CYCLE_DETECTED"));
});

test("rejects disconnected nodes", () => {
  const workflow = validWorkflow();

  workflow.nodes.push({
    id: "action-2",
    type: "action",
    data: { action: "log_event" },
  });

  const result = validateWorkflow(workflow);

  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.code === "DISCONNECTED_NODE"));
});

test("rejects invalid debounce configuration", () => {
  const workflow = validWorkflow();
  workflow.nodes[0].data.debounceMs = 70000;

  const result = validateWorkflow(workflow);

  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.code === "INVALID_TRIGGER_CONFIG"));
});
