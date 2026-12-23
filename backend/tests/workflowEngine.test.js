const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Subject } = require("rxjs");

const {
  WorkflowEngine,
  summarizeOutcome,
} = require("../src/workflow-engine/engine/workflowEngine");

const { compile } = require("../src/workflow-engine/compiler/ruleCompiler");
const { EXECUTION_STATUS } = require("../src/workflow-engine/config/constants");

function validWorkflow() {
  return {
    name: "Engine Test Workflow",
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
          params: { message: "High temperature" },
        },
      },
    ],
    edges: [
      { id: "edge-1", source: "trigger-1", target: "condition-1" },
      {
        id: "edge-2",
        source: "condition-1",
        target: "action-1",
        sourceHandle: "true",
      },
    ],
  };
}

function createHarness(actionImplementation) {
  const eventSource$ = new Subject();
  const statuses = [];
  const logs = [];
  const stats = [];
  const results = [];
  const outcomes = [];

  const actionHandler = {
    run: actionImplementation || (async () => ({ success: true })),
  };

  const hooks = {
    onStatus: (status, details) => statuses.push({ status, details }),
    onLog: (level, message, meta) => logs.push({ level, message, meta }),
    onStats: delta => stats.push(delta),
    onResult: patch => results.push(patch),
    onOutcome: outcome => outcomes.push(outcome),
  };

  const engine = new WorkflowEngine({
    plan: compile(validWorkflow()),
    eventSource$,
    actionHandler,
    hooks,
    executionId: "execution-test-1",
  });

  return {
    engine,
    eventSource$,
    statuses,
    logs,
    stats,
    results,
    outcomes,
  };
}

function wait(ms = 30) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

test("starts the engine and reports RUNNING status", () => {
  const harness = createHarness();

  harness.engine.start();

  assert.equal(harness.engine.isActive, true);
  assert.equal(harness.statuses[0].status, EXECUTION_STATUS.RUNNING);

  harness.engine.stop();
});

test("rejects starting an already started engine", () => {
  const harness = createHarness();

  harness.engine.start();

  assert.throws(
    () => harness.engine.start(),
    /Engine already started/
  );

  harness.engine.stop();
});

test("stops an active engine and reports STOPPED status", () => {
  const harness = createHarness();

  harness.engine.start();

  const stopped = harness.engine.stop();

  assert.equal(stopped, true);
  assert.equal(harness.engine.isActive, false);
  assert.equal(
    harness.statuses.at(-1).status,
    EXECUTION_STATUS.STOPPED
  );
});

test("returns false when stopping an inactive engine", () => {
  const harness = createHarness();

  assert.equal(harness.engine.stop(), false);
});

test("processes matching telemetry events", async () => {
  const harness = createHarness();

  harness.engine.start();

  harness.eventSource$.next({
    type: "sensor_data",
    data: { temperature: 90 },
  });

  await wait();

  assert.ok(
    harness.stats.some(delta => delta.eventsMatched === 1)
  );

  assert.ok(
    harness.stats.some(delta => delta.conditionsMatched === 1)
  );

  assert.ok(
    harness.stats.some(delta => delta.actionsExecuted === 1)
  );

  assert.equal(harness.outcomes.length, 1);
  assert.equal(harness.outcomes[0].result, "ACTIONS_EXECUTED");

  harness.engine.stop();
});

test("ignores telemetry events with an unrelated type", async () => {
  const harness = createHarness();

  harness.engine.start();

  harness.eventSource$.next({
    type: "other_event",
    data: { temperature: 90 },
  });

  await wait();

  assert.equal(harness.stats.length, 0);
  assert.equal(harness.outcomes.length, 0);

  harness.engine.stop();
});

test("tracks conditions that do not match", async () => {
  const harness = createHarness();

  harness.engine.start();

  harness.eventSource$.next({
    type: "sensor_data",
    data: { temperature: 40 },
  });

  await wait();

  assert.ok(
    harness.stats.some(delta => delta.conditionsNotMatched === 1)
  );

  assert.equal(harness.outcomes[0].result, "NOT_MATCHED");

  harness.engine.stop();
});

test("tracks invalid condition data", async () => {
  const harness = createHarness();

  harness.engine.start();

  harness.eventSource$.next({
    type: "sensor_data",
    data: {},
  });

  await wait();

  assert.ok(
    harness.stats.some(delta => delta.conditionsInvalid === 1)
  );

  assert.equal(harness.outcomes[0].result, "INVALID_DATA");

  harness.engine.stop();
});

test("tracks malformed event data", () => {
  const harness = createHarness();

  harness.engine.start();

  harness.eventSource$.next({
    type: "sensor_data",
    data: "invalid",
  });

  assert.ok(
    harness.stats.some(delta => delta.eventsInvalid === 1)
  );

  assert.ok(
    harness.logs.some(log => log.level === "warn")
  );

  harness.engine.stop();
});

test("tracks action failures without failing the engine", async () => {
  const harness = createHarness(async () => {
    throw new Error("Simulated action failure");
  });

  harness.engine.start();

  harness.eventSource$.next({
    type: "sensor_data",
    data: { temperature: 90 },
  });

  await wait();

  assert.ok(
    harness.stats.some(delta => delta.actionsFailed === 1)
  );

  assert.equal(harness.outcomes[0].result, "ACTIONS_FAILED");
  assert.equal(harness.engine.isActive, true);

  harness.engine.stop();
});

test("unsubscribes from the event source when stopped", () => {
  const harness = createHarness();

  harness.engine.start();

  assert.equal(harness.eventSource$.observers.length, 1);

  harness.engine.stop();

  assert.equal(harness.eventSource$.observers.length, 0);
});

test("finishes when the event source completes", () => {
  const harness = createHarness();

  harness.engine.start();
  harness.eventSource$.complete();

  assert.equal(harness.engine.isActive, false);
  assert.equal(
    harness.statuses.at(-1).status,
    EXECUTION_STATUS.COMPLETED
  );
});

test("finishes with FAILED status when the event source errors", () => {
  const harness = createHarness();

  harness.engine.start();
  harness.eventSource$.error(new Error("Source failed"));

  assert.equal(harness.engine.isActive, false);
  assert.equal(
    harness.statuses.at(-1).status,
    EXECUTION_STATUS.FAILED
  );

  assert.equal(
    harness.statuses.at(-1).details.error,
    "Source failed"
  );
});

test("does not process events after stopping", async () => {
  const harness = createHarness();

  harness.engine.start();
  harness.engine.stop();

  harness.eventSource$.next({
    type: "sensor_data",
    data: { temperature: 90 },
  });

  await wait();

  assert.equal(harness.outcomes.length, 0);
  assert.equal(harness.stats.length, 0);
});

test("summarizes successful action outcomes", () => {
  const summary = summarizeOutcome({
    event: { type: "sensor_data" },
    conditions: [{ nodeId: "condition-1", outcome: "MATCHED" }],
    actions: [{ nodeId: "action-1", action: "send_alert", status: "EXECUTED" }],
  });

  assert.equal(summary.result, "ACTIONS_EXECUTED");
  assert.equal(summary.eventType, "sensor_data");
});

test("summarizes partially failed actions", () => {
  const summary = summarizeOutcome({
    event: { type: "sensor_data" },
    conditions: [],
    actions: [
      { nodeId: "action-1", action: "send_alert", status: "EXECUTED" },
      { nodeId: "action-2", action: "log_event", status: "FAILED", error: "Failed" },
    ],
  });

  assert.equal(summary.result, "ACTIONS_PARTIALLY_FAILED");
});

test("summarizes completely failed actions", () => {
  const summary = summarizeOutcome({
    event: { type: "sensor_data" },
    conditions: [],
    actions: [
      { nodeId: "action-1", action: "send_alert", status: "FAILED" },
    ],
  });

  assert.equal(summary.result, "ACTIONS_FAILED");
});

test("summarizes unmatched conditions", () => {
  const summary = summarizeOutcome({
    event: { type: "sensor_data" },
    conditions: [{ nodeId: "condition-1", outcome: "NOT_MATCHED" }],
    actions: [],
  });

  assert.equal(summary.result, "NOT_MATCHED");
});

test("summarizes invalid condition data", () => {
  const summary = summarizeOutcome({
    event: { type: "sensor_data" },
    conditions: [{ nodeId: "condition-1", outcome: "INVALID_DATA" }],
    actions: [],
  });

  assert.equal(summary.result, "INVALID_DATA");
});
