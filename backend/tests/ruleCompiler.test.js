const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Subject, firstValueFrom } = require("rxjs");

const {
  compile,
  evaluateEvent,
  buildStream,
} = require("../src/workflow-engine/compiler/ruleCompiler");

function validWorkflow() {
  return {
    id: "workflow-test-1",
    name: "Rule Compiler Test",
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
      {
        id: "action-2",
        type: "action",
        data: {
          action: "log_event",
          params: {},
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
      {
        id: "edge-3",
        source: "condition-1",
        target: "action-2",
        sourceHandle: "false",
      },
    ],
  };
}

test("compiles a valid workflow into an execution plan", () => {
  const plan = compile(validWorkflow());

  assert.equal(plan.workflowId, "workflow-test-1");
  assert.equal(plan.workflowName, "Rule Compiler Test");
  assert.equal(plan.triggers.length, 1);
  assert.equal(plan.summary.conditions, 1);
  assert.equal(plan.summary.actions, 2);
  assert.equal(plan.summary.edges, 3);
});

test("creates a topological execution order", () => {
  const plan = compile(validWorkflow());

  assert.deepEqual(plan.executionOrder, [
    "trigger-1",
    "condition-1",
    "action-1",
    "action-2",
  ]);
});

test("stores trigger configuration in the compiled plan", () => {
  const workflow = validWorkflow();
  workflow.nodes[0].data.debounceMs = 500;
  workflow.nodes[0].data.distinctField = "temperature";

  const plan = compile(workflow);

  assert.equal(plan.triggers[0].event, "sensor_data");
  assert.equal(plan.triggers[0].debounceMs, 500);
  assert.equal(plan.triggers[0].distinctField, "temperature");
});

test("rejects invalid workflows during compilation", () => {
  const workflow = validWorkflow();
  workflow.nodes[0].data.event = "";

  assert.throws(() => compile(workflow));
});

test("executes the true branch when condition matches", () => {
  const plan = compile(validWorkflow());

  const result = evaluateEvent(
    plan,
    plan.triggers[0],
    { temperature: 90 }
  );

  assert.equal(result.conditions[0].outcome, "MATCHED");
  assert.deepEqual(
    result.actions.map(action => action.action),
    ["send_alert"]
  );
});

test("executes the false branch when condition does not match", () => {
  const plan = compile(validWorkflow());

  const result = evaluateEvent(
    plan,
    plan.triggers[0],
    { temperature: 50 }
  );

  assert.equal(result.conditions[0].outcome, "NOT_MATCHED");
  assert.deepEqual(
    result.actions.map(action => action.action),
    ["log_event"]
  );
});

test("does not execute either branch for invalid condition data", () => {
  const plan = compile(validWorkflow());

  const result = evaluateEvent(
    plan,
    plan.triggers[0],
    {}
  );

  assert.equal(result.conditions[0].outcome, "INVALID_DATA");
  assert.equal(result.actions.length, 0);
});

test("does not execute actions belonging to the inactive branch", () => {
  const plan = compile(validWorkflow());

  const result = evaluateEvent(
    plan,
    plan.triggers[0],
    { temperature: 90 }
  );

  assert.equal(
    result.actions.some(action => action.action === "log_event"),
    false
  );
});

test("evaluates chained conditions in sequence", () => {
  const workflow = validWorkflow();

  workflow.nodes.push({
    id: "condition-2",
    type: "condition",
    data: { field: "humidity", operator: ">", value: 50 },
  });

  workflow.edges.push(
    {
      id: "edge-4",
      source: "condition-1",
      target: "condition-2",
      sourceHandle: "true",
    },
    {
      id: "edge-5",
      source: "condition-2",
      target: "action-1",
      sourceHandle: "true",
    }
  );

  const plan = compile(workflow);

  const result = evaluateEvent(
    plan,
    plan.triggers[0],
    { temperature: 90, humidity: 70 }
  );

  assert.equal(result.conditions.length, 2);
  assert.equal(result.conditions[1].outcome, "MATCHED");
});

test("does not evaluate the second condition when the first condition fails", () => {
  const workflow = validWorkflow();

  workflow.nodes.push({
    id: "condition-2",
    type: "condition",
    data: { field: "humidity", operator: ">", value: 50 },
  });

  workflow.edges.push({
    id: "edge-4",
    source: "condition-1",
    target: "condition-2",
    sourceHandle: "true",
  });

  const plan = compile(workflow);

  const result = evaluateEvent(
    plan,
    plan.triggers[0],
    { temperature: 50, humidity: 70 }
  );

  assert.equal(result.conditions.length, 1);
  assert.equal(result.conditions[0].outcome, "NOT_MATCHED");
});

test("executes a shared downstream action only once", () => {
  const workflow = validWorkflow();

  workflow.nodes.push({
    id: "condition-2",
    type: "condition",
    data: { field: "humidity", operator: ">", value: 50 },
  });

  workflow.edges.push(
    {
      id: "edge-4",
      source: "condition-1",
      target: "condition-2",
      sourceHandle: "true",
    },
    {
      id: "edge-5",
      source: "condition-2",
      target: "action-1",
      sourceHandle: "true",
    }
  );

  const plan = compile(workflow);

  const result = evaluateEvent(
    plan,
    plan.triggers[0],
    { temperature: 90, humidity: 70 }
  );

  assert.equal(
    result.actions.filter(action => action.nodeId === "action-1").length,
    1
  );
});

test("ignores events that do not match the trigger type", async () => {
  const plan = compile(validWorkflow());
  const source$ = new Subject();
  let executed = 0;

  const resultPromise = firstValueFrom(
    buildStream(plan, source$, {
      executeAction: () => {
        executed++;
      },
    })
  );

  source$.next({
    type: "different_event",
    data: { temperature: 90 },
  });

  source$.next({
    type: "sensor_data",
    data: { temperature: 90 },
  });

  const result = await resultPromise;

  assert.equal(executed, 1);
  assert.equal(result.actions[0].action, "send_alert");
});

test("reports malformed event data", async () => {
  const plan = compile(validWorkflow());
  const source$ = new Subject();
  let invalidReason;

  const subscription = buildStream(plan, source$, {
    executeAction: () => {},
    onInvalidEvent: (event, reason) => {
      invalidReason = reason;
    },
  }).subscribe();

  source$.next({
    type: "sensor_data",
    data: "invalid",
  });

  assert.equal(invalidReason, "Event data must be an object");

  subscription.unsubscribe();
});

test("runs actions sequentially for one event", async () => {
  const plan = compile(validWorkflow());
  const source$ = new Subject();
  const executionOrder = [];

  const resultPromise = firstValueFrom(
    buildStream(plan, source$, {
      executeAction: async action => {
        executionOrder.push(action.action);
      },
    })
  );

  source$.next({
    type: "sensor_data",
    data: { temperature: 90 },
  });

  await resultPromise;

  assert.deepEqual(executionOrder, ["send_alert"]);
});

test("continues processing when an action fails", async () => {
  const plan = compile(validWorkflow());
  const source$ = new Subject();
  const results = [];

  const subscription = buildStream(plan, source$, {
    executeAction: async action => {
      if (action.action === "send_alert") {
        throw new Error("Simulated action failure");
      }
      return "success";
    },
  }).subscribe(result => {
    results.push(result);
  });

  source$.next({
    type: "sensor_data",
    data: { temperature: 90 },
  });

  await new Promise(resolve => setTimeout(resolve, 20));

  assert.equal(results.length, 1);
  assert.equal(results[0].actions[0].status, "FAILED");
  assert.equal(
    results[0].actions[0].error,
    "Simulated action failure"
  );

  subscription.unsubscribe();
});

test("reports event evaluation through the callback", async () => {
  const plan = compile(validWorkflow());
  const source$ = new Subject();
  let evaluation;

  const resultPromise = firstValueFrom(
    buildStream(plan, source$, {
      executeAction: () => {},
      onEvaluated: (event, trigger, result) => {
        evaluation = result;
      },
    })
  );

  source$.next({
    type: "sensor_data",
    data: { temperature: 90 },
  });

  await resultPromise;

  assert.equal(evaluation.conditions[0].outcome, "MATCHED");
});

test("processes multiple events through the stream", async () => {
  const plan = compile(validWorkflow());
  const source$ = new Subject();
  const results = [];

  const subscription = buildStream(plan, source$, {
    executeAction: () => {},
  }).subscribe(result => {
    results.push(result);
  });

  source$.next({
    type: "sensor_data",
    data: { temperature: 90 },
  });

  source$.next({
    type: "sensor_data",
    data: { temperature: 50 },
  });

  await new Promise(resolve => setTimeout(resolve, 20));

  assert.equal(results.length, 2);
  assert.equal(results[0].actions[0].action, "send_alert");
  assert.equal(results[1].actions[0].action, "log_event");

  subscription.unsubscribe();
});
