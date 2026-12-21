
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const {
  compile,
  evaluateEvent,
} = require("../workflow-engine/compiler/ruleCompiler");

const {
  CONDITION_OUTCOME,
} = require("../workflow-engine/config/constants");

const BASE_URL = "http://localhost:5000/api";
const TEST_ID = randomUUID();

const EVENT_TYPE = `nexusflow_branch_test_${TEST_ID}`;
const TRUE_MESSAGE = `TRUE branch executed ${TEST_ID}`;
const FALSE_MESSAGE = `FALSE branch executed ${TEST_ID}`;

const nodes = [
  {
    id: "branch-trigger",
    type: "trigger",
    data: { event: EVENT_TYPE },
  },
  {
    id: "branch-condition",
    type: "condition",
    data: {
      field: "temperature",
      operator: ">",
      value: 40,
    },
  },
  {
    id: "true-action",
    type: "action",
    data: {
      action: "log_event",
      params: { message: TRUE_MESSAGE },
    },
  },
  {
    id: "false-action",
    type: "action",
    data: {
      action: "log_event",
      params: { message: FALSE_MESSAGE },
    },
  },
];

const edges = [
  {
    id: "edge-trigger-condition",
    source: "branch-trigger",
    target: "branch-condition",
  },
  {
    id: "edge-true",
    source: "branch-condition",
    sourceHandle: "true",
    target: "true-action",
  },
  {
    id: "edge-false",
    source: "branch-condition",
    sourceHandle: "false",
    target: "false-action",
  },
];

async function request(path, options = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  const body = await response.json();

  if (!response.ok) {
    throw new Error(
      `${options.method || "GET"} ${path} failed (${response.status}): ${JSON.stringify(body)}`
    );
  }

  return body.data ?? body;
}

const sleep = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

async function getLogs(executionId) {
  const logs = await request(`/executions/${executionId}/logs`);

  assert.ok(Array.isArray(logs), "Execution logs must be an array");

  return logs;
}

function countMessage(logs, message) {
  return logs.filter((log) =>
    log.message?.includes(message)
  ).length;
}

async function waitForMessage(executionId, message) {
  for (let attempt = 0; attempt < 15; attempt++) {
    const logs = await getLogs(executionId);

    if (countMessage(logs, message) > 0) {
      return logs;
    }

    await sleep(1000);
  }

  throw new Error(`Expected log message not found: ${message}`);
}

async function run() {
  let workflowId;
  let executionId;
  let executionStarted = false;

  try {
    console.log("\n1. Testing condition evaluation...");

    const workflow = {
      id: `branch-test-${TEST_ID}`,
      name: `Branching Test ${TEST_ID}`,
      nodes,
      edges,
    };

    const plan = compile(workflow);
    const trigger = plan.triggers[0];

    const trueResult = evaluateEvent(plan, trigger, {
      temperature: 45,
    });

    assert.equal(
      trueResult.conditions[0].outcome,
      CONDITION_OUTCOME.MATCHED
    );

    assert.deepEqual(
      trueResult.actions.map((action) => action.nodeId),
      ["true-action"]
    );

    console.log("PASS: TRUE branch evaluation");

    const falseResult = evaluateEvent(plan, trigger, {
      temperature: 20,
    });

    assert.equal(
      falseResult.conditions[0].outcome,
      CONDITION_OUTCOME.NOT_MATCHED
    );

    assert.deepEqual(
      falseResult.actions.map((action) => action.nodeId),
      ["false-action"]
    );

    console.log("PASS: FALSE branch evaluation");

    const invalidResult = evaluateEvent(plan, trigger, {});

    assert.equal(
      invalidResult.conditions[0].outcome,
      CONDITION_OUTCOME.INVALID_DATA
    );

    assert.equal(
      invalidResult.actions.length,
      0,
      "Invalid data must not execute either branch"
    );

    console.log("PASS: Invalid data executes neither branch");

    console.log("\n2. Creating API test workflow...");

    const created = await request("/workflows", {
      method: "POST",
      body: JSON.stringify({
        name: `Branching Integration Test ${TEST_ID}`,
        nodes,
        edges,
      }),
    });

    workflowId = created.id;
    assert.ok(workflowId, "Workflow ID was not returned");

    console.log("PASS: Workflow created");

    console.log("\n3. Validating workflow...");

    const validation = await request(
      `/workflows/${workflowId}/validate`,
      {
        method: "POST",
        body: JSON.stringify({}),
      }
    );

    assert.equal(
      validation.valid,
      true,
      JSON.stringify(validation.errors)
    );

    console.log("PASS: Workflow validation");

    console.log("\n4. Compiling workflow...");

    await request(`/workflows/${workflowId}/compile`, {
      method: "POST",
      body: JSON.stringify({}),
    });

    console.log("PASS: Workflow compilation");

    console.log("\n5. Starting execution...");

    const started = await request("/executions", {
      method: "POST",
      body: JSON.stringify({ workflowId }),
    });

    executionId = started.id;
    assert.ok(executionId, "Execution ID was not returned");

    executionStarted = true;

    console.log("PASS: Execution started");

    console.log("\n6. Testing TRUE branch through API...");

    await request("/events", {
      method: "POST",
      body: JSON.stringify({
        type: EVENT_TYPE,
        data: {
          testId: TEST_ID,
          temperature: 45,
        },
        source: "testWorkflowBranching",
      }),
    });

    let logs = await waitForMessage(executionId, TRUE_MESSAGE);

    assert.equal(countMessage(logs, TRUE_MESSAGE), 1);
    assert.equal(countMessage(logs, FALSE_MESSAGE), 0);

    console.log("PASS: TRUE action executed; FALSE action did not");

    console.log("\n7. Testing FALSE branch through API...");

    await request("/events", {
      method: "POST",
      body: JSON.stringify({
        type: EVENT_TYPE,
        data: {
          testId: TEST_ID,
          temperature: 20,
        },
        source: "testWorkflowBranching",
      }),
    });

    logs = await waitForMessage(executionId, FALSE_MESSAGE);

    assert.equal(countMessage(logs, TRUE_MESSAGE), 1);
    assert.equal(countMessage(logs, FALSE_MESSAGE), 1);

    console.log("PASS: FALSE action executed; TRUE action did not");

    console.log("\n8. Stopping execution...");

    await request(`/executions/${executionId}/stop`, {
      method: "POST",
      body: JSON.stringify({}),
    });

    executionStarted = false;

    const finalExecution = await request(
      `/executions/${executionId}`
    );

    assert.equal(finalExecution.status, "STOPPED");

    console.log("PASS: Execution stopped successfully");

    console.log("\nALL WORKFLOW BRANCHING TESTS PASSED");
  } finally {
    if (executionStarted && executionId) {
      try {
        await request(`/executions/${executionId}/stop`, {
          method: "POST",
          body: JSON.stringify({}),
        });
      } catch (error) {
        console.error("Cleanup: Could not stop execution:", error.message);
      }
    }

    if (workflowId) {
      try {
        await request(`/workflows/${workflowId}`, {
          method: "DELETE",
        });

        console.log("Temporary test workflow deleted.");
      } catch (error) {
        console.error("Cleanup: Could not delete workflow:", error.message);
      }
    }
  }
}

run().catch((error) => {
  console.error("\nWORKFLOW BRANCHING TEST FAILED");
  console.error(error);
  process.exitCode = 1;
});
