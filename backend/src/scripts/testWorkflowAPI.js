
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const BASE_URL = "http://localhost:5000/api";
const TEST_ID = randomUUID();
const EVENT_TYPE = `nexusflow_test_${TEST_ID}`;
const LOG_MESSAGE = `NexusFlow workflow API test ${TEST_ID}`;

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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function run() {
  let workflowId;
  let executionId;
  let executionStarted = false;

  try {
    console.log("\n1. Creating test workflow...");

    const created = await request("/workflows", {
      method: "POST",
      body: JSON.stringify({
        name: `API Integration Test ${TEST_ID}`,
        nodes: [
          {
            id: "test-trigger",
            type: "trigger",
            data: { event: EVENT_TYPE },
          },
          {
            id: "test-action",
            type: "action",
            data: {
              action: "log_event",
              params: { message: LOG_MESSAGE },
            },
          },
        ],
        edges: [
          {
            id: "test-edge",
            source: "test-trigger",
            target: "test-action",
          },
        ],
      }),
    });

    workflowId = created.id;
    assert.ok(workflowId, "Workflow ID was not returned");
    console.log("PASS: Workflow created:", workflowId);

    console.log("\n2. Validating workflow...");

    const validation = await request(
      `/workflows/${workflowId}/validate`,
      { method: "POST", body: JSON.stringify({}) }
    );

    assert.equal(validation.valid, true, JSON.stringify(validation.errors));
    console.log("PASS: Workflow validation succeeded");

    console.log("\n3. Compiling workflow...");

    const compilation = await request(
      `/workflows/${workflowId}/compile`,
      { method: "POST", body: JSON.stringify({}) }
    );

    assert.ok(compilation, "Compilation response is empty");
    console.log("PASS: Workflow compilation succeeded");

    console.log("\n4. Starting execution...");

    const started = await request("/executions", {
      method: "POST",
      body: JSON.stringify({ workflowId }),
    });

    executionId = started.id;
    assert.ok(executionId, "Execution ID was not returned");
    executionStarted = true;
    console.log("PASS: Execution started:", executionId);

    console.log("\n5. Publishing matching event...");

    await request("/events", {
      method: "POST",
      body: JSON.stringify({
        type: EVENT_TYPE,
        data: {
          testId: TEST_ID,
          temperature: 42,
        },
        source: "testWorkflowAPI",
      }),
    });

    console.log("PASS: Event accepted by API");

    console.log("\n6. Checking execution logs...");

    let actionFound = false;

    for (let attempt = 0; attempt < 15; attempt++) {
      const logs = await request(`/executions/${executionId}/logs`);

      if (
        Array.isArray(logs) &&
        logs.some((log) => log.message?.includes(LOG_MESSAGE))
      ) {
        actionFound = true;
        break;
      }

      await sleep(1000);
    }

    assert.equal(
      actionFound,
      true,
      "Expected action message was not found in execution logs"
    );

    console.log("PASS: Matching event triggered the log_event action");

    console.log("\n7. Stopping execution...");

    await request(`/executions/${executionId}/stop`, {
      method: "POST",
      body: JSON.stringify({}),
    });

    executionStarted = false;

    const finalExecution = await request(
      `/executions/${executionId}`
    );

    assert.equal(
      finalExecution.status,
      "STOPPED",
      `Expected STOPPED, received ${finalExecution.status}`
    );

    console.log("PASS: Execution stopped successfully");

    console.log("\nALL WORKFLOW API INTEGRATION TESTS PASSED");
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
  console.error("\nWORKFLOW API TEST FAILED");
  console.error(error);
  process.exitCode = 1;
});
