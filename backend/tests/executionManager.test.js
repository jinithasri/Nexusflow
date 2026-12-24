
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Subject } = require("rxjs");

const {
  ExecutionManager,
} = require("../src/workflow-engine/engine/executionManager");

const {
  EXECUTION_STATUS,
} = require("../src/workflow-engine/config/constants");

function validWorkflow() {
  return {
    id: "workflow-test-1",
    name: "Execution Manager Test",
    nodes: [
      {
        id: "trigger-1",
        type: "trigger",
        data: { event: "sensor_data" },
      },
      {
        id: "action-1",
        type: "action",
        data: {
          action: "log_event",
          params: { message: "Test event logged" },
        },
      },
    ],
    edges: [
      {
        id: "edge-1",
        source: "trigger-1",
        target: "action-1",
      },
    ],
  };
}

function createRepository() {
  const records = new Map();
  const logs = new Map();

  return {
    records,
    logs,

    async create(data) {
      const record = {
        id: `execution-${records.size + 1}`,
        createdAt: new Date().toISOString(),
        status: EXECUTION_STATUS.CREATED,
        stats: {
          eventsMatched: 0,
          eventsInvalid: 0,
          conditionsMatched: 0,
          conditionsNotMatched: 0,
          conditionsInvalid: 0,
          actionsExecuted: 0,
          actionsFailed: 0,
        },
        logCount: 0,
        ...structuredClone(data),
      };

      records.set(record.id, record);
      logs.set(record.id, []);

      return structuredClone(record);
    },

    async findById(id) {
      const record = records.get(id);
      return record ? structuredClone(record) : undefined;
    },

    async update(id, patch) {
      const record = records.get(id);
      if (!record) return undefined;

      Object.assign(record, structuredClone(patch));
      return structuredClone(record);
    },

    async appendLog(id, entry) {
      const record = records.get(id);
      if (!record) return undefined;

      const executionLogs = logs.get(id) || [];

      const log = {
        executionId: id,
        seq: executionLogs.length + 1,
        timestamp: new Date().toISOString(),
        ...structuredClone(entry),
      };

      executionLogs.push(log);
      logs.set(id, executionLogs);
      record.logCount = executionLogs.length;

      return structuredClone(log);
    },

    async incrementStats(id, delta) {
      const record = records.get(id);
      if (!record) return;

      for (const [key, amount] of Object.entries(delta)) {
        record.stats[key] = (record.stats[key] || 0) + amount;
      }
    },

    async findAll(filter = {}) {
      return [...records.values()]
        .filter(record =>
          (!filter.workflowId || record.workflowId === filter.workflowId) &&
          (!filter.status || record.status === filter.status)
        )
        .map(record => structuredClone(record));
    },

    async getLogs(id) {
      if (!records.has(id)) return undefined;
      return structuredClone(logs.get(id) || []);
    },

    async findRunning() {
      return [...records.values()]
        .filter(record => record.status === EXECUTION_STATUS.RUNNING)
        .map(record => structuredClone(record));
    },
  };
}

function createHarness() {
  const eventBus = {
    events$: new Subject(),
  };

  const executionRepository = createRepository();

  const actionHandler = {
    has: () => true,
    run: async () => ({ success: true }),
  };

  const manager = new ExecutionManager({
    eventBus,
    executionRepository,
    actionHandler,
  });

  return {
    manager,
    eventBus,
    executionRepository,
    actionHandler,
  };
}

function wait(ms = 50) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

test("starts an execution and persists its record", async () => {
  const harness = createHarness();

  const execution = await harness.manager.start(validWorkflow());

  assert.ok(execution.id);
  assert.equal(execution.workflowId, "workflow-test-1");
  assert.equal(execution.status, EXECUTION_STATUS.RUNNING);
  assert.equal(harness.manager.activeCount, 1);
});

test("rejects starting the same workflow twice", async () => {
  const harness = createHarness();

  await harness.manager.start(validWorkflow());

  await assert.rejects(
    () => harness.manager.start(validWorkflow()),
    error =>
  error.statusCode === 409 &&
  error.message.includes("already has a running or starting execution")
  );

  assert.equal(harness.manager.activeCount, 1);
});

test("rejects workflows containing unsupported actions", async () => {
  const harness = createHarness();

  harness.actionHandler.has = () => false;

  await assert.rejects(
    () => harness.manager.start(validWorkflow())
  );

  assert.equal(harness.manager.activeCount, 0);
});

test("retrieves an execution by ID", async () => {
  const harness = createHarness();

  const started = await harness.manager.start(validWorkflow());
  const execution = await harness.manager.get(started.id);

  assert.equal(execution.id, started.id);
  assert.equal(execution.status, EXECUTION_STATUS.RUNNING);

  await harness.manager.stop(started.id);
});

test("throws when retrieving an unknown execution", async () => {
  const harness = createHarness();

  await assert.rejects(
    () => harness.manager.get("missing-execution")
  );
});

test("stops an active execution", async () => {
  const harness = createHarness();

  const started = await harness.manager.start(validWorkflow());
  const stopped = await harness.manager.stop(started.id);

  assert.equal(stopped.status, EXECUTION_STATUS.STOPPED);
  assert.equal(harness.manager.activeCount, 0);
});

test("rejects stopping an inactive execution", async () => {
  const harness = createHarness();

  await assert.rejects(
    () => harness.manager.stop("missing-execution")
  );
});

test("lists all executions", async () => {
  const harness = createHarness();

  await harness.manager.start(validWorkflow());
  await harness.manager.stop("execution-1");

  const executions = await harness.manager.list();

  assert.equal(executions.length, 1);
  assert.equal(executions[0].id, "execution-1");
});

test("filters executions by workflow ID", async () => {
  const harness = createHarness();

  await harness.manager.start(validWorkflow());

  const executions = await harness.manager.list({
    workflowId: "workflow-test-1",
  });

  assert.equal(executions.length, 1);
  assert.equal(executions[0].workflowId, "workflow-test-1");
});

test("returns execution logs", async () => {
  const harness = createHarness();

  const execution = await harness.manager.start(validWorkflow());

  const executionLogs = await harness.manager.getLogs(execution.id);

  assert.ok(Array.isArray(executionLogs));
  assert.ok(executionLogs.length > 0);

  await harness.manager.stop(execution.id);
});

test("filters execution logs by level", async () => {
  const harness = createHarness();

  const execution = await harness.manager.start(validWorkflow());

  await harness.executionRepository.appendLog(execution.id, {
    level: "error",
    message: "Test error",
  });

  const errorLogs = await harness.manager.getLogs(execution.id, {
    level: "error",
  });

  assert.ok(errorLogs.length > 0);
  assert.ok(errorLogs.every(log => log.level === "error"));

  await harness.manager.stop(execution.id);
});

test("limits the number of returned logs", async () => {
  const harness = createHarness();

  const execution = await harness.manager.start(validWorkflow());

  for (let i = 0; i < 5; i++) {
    await harness.executionRepository.appendLog(execution.id, {
      level: "info",
      message: `Test log ${i}`,
    });
  }

  const logs = await harness.manager.getLogs(execution.id, {
    limit: 2,
  });

  assert.equal(logs.length, 2);

  await harness.manager.stop(execution.id);
});

test("reports active executions for a workflow", async () => {
  const harness = createHarness();

  await harness.manager.start(validWorkflow());

  assert.equal(
    harness.manager.hasRunningForWorkflow("workflow-test-1"),
    true
  );

  await harness.manager.stop("execution-1");

  assert.equal(
    harness.manager.hasRunningForWorkflow("workflow-test-1"),
    false
  );
});

test("processes events and updates execution statistics", async () => {
  const harness = createHarness();

  const execution = await harness.manager.start(validWorkflow());

  harness.eventBus.events$.next({
    type: "sensor_data",
    data: { temperature: 90 },
  });

  await wait();

  const updated = await harness.manager.get(execution.id);

  assert.equal(updated.stats.eventsMatched, 1);
  assert.equal(updated.stats.actionsExecuted, 1);

  await harness.manager.stop(execution.id);
});

test("stopAll stops all active executions", async () => {
  const harness = createHarness();

  await harness.manager.start(validWorkflow());

  const secondWorkflow = validWorkflow();
  secondWorkflow.id = "workflow-test-2";

  await harness.manager.start(secondWorkflow);

  assert.equal(harness.manager.activeCount, 2);

  await harness.manager.stopAll();

  assert.equal(harness.manager.activeCount, 0);
});

test("returns false when checking a workflow with no active execution", () => {
  const harness = createHarness();

  assert.equal(
    harness.manager.hasRunningForWorkflow("unknown-workflow"),
    false
  );
});

test("tracks action failures without crashing the manager", async () => {
  const harness = createHarness();

  harness.actionHandler.run = async () => {
    throw new Error("Simulated action failure");
  };

  const execution = await harness.manager.start(validWorkflow());

  harness.eventBus.events$.next({
    type: "sensor_data",
    data: { temperature: 90 },
  });

  await wait();

  const updated = await harness.manager.get(execution.id);

  assert.equal(updated.stats.actionsFailed, 1);
  assert.equal(updated.status, EXECUTION_STATUS.RUNNING);

  await harness.manager.stop(execution.id);
});

test("stops processing events after an execution is stopped", async () => {
  const harness = createHarness();

  const execution = await harness.manager.start(validWorkflow());

  await harness.manager.stop(execution.id);

  harness.eventBus.events$.next({
    type: "sensor_data",
    data: { temperature: 90 },
  });

  await wait();

  const updated = await harness.manager.get(execution.id);

  assert.equal(updated.stats.eventsMatched, 0);
});

test("recovers a running execution using its existing ID", async () => {
  const harness = createHarness();

  const workflow = validWorkflow();

  harness.executionRepository.records.set("execution-recovery-1", {
    id: "execution-recovery-1",
    workflowId: workflow.id,
    workflowName: workflow.name,
    status: EXECUTION_STATUS.RUNNING,
    statusHistory: [{ status: EXECUTION_STATUS.RUNNING }],
    result: {},
    stats: {},
    logCount: 0,
  });

  harness.executionRepository.findRunning = async () => [
    await harness.executionRepository.findById("execution-recovery-1"),
  ];

  const recoveredWorkflowRepo = {
    findById: async id => id === workflow.id ? workflow : undefined,
  };

  const manager = new ExecutionManager({
    eventBus: harness.eventBus,
    executionRepository: harness.executionRepository,
    actionHandler: harness.actionHandler,
    workflowRepository: recoveredWorkflowRepo,
  });

  const result = await manager.recoverRunning();

  assert.equal(result.found, 1);
  assert.deepEqual(result.recovered, ["execution-recovery-1"]);
  assert.deepEqual(result.failed, []);
  assert.equal(manager.activeCount, 1);

  await manager.stop("execution-recovery-1");
});

test("marks recovery as failed when the original workflow is missing", async () => {
  const harness = createHarness();

  harness.executionRepository.records.set("execution-missing-workflow", {
    id: "execution-missing-workflow",
    workflowId: "missing-workflow",
    status: EXECUTION_STATUS.RUNNING,
    statusHistory: [{ status: EXECUTION_STATUS.RUNNING }],
    result: {},
    stats: {},
    logCount: 0,
  });

  harness.executionRepository.findRunning = async () => [
    await harness.executionRepository.findById("execution-missing-workflow"),
  ];

  const manager = new ExecutionManager({
    eventBus: harness.eventBus,
    executionRepository: harness.executionRepository,
    actionHandler: harness.actionHandler,
    workflowRepository: {
      findById: async () => undefined,
    },
  });

  const result = await manager.recoverRunning();

  const execution = await manager.get("execution-missing-workflow");

  assert.equal(result.found, 1);
  assert.deepEqual(result.recovered, []);
  assert.deepEqual(result.failed, ["execution-missing-workflow"]);
  assert.equal(execution.status, EXECUTION_STATUS.FAILED);
  assert.match(execution.error, /Recovery failed/);
});

test("marks recovery as failed when an action handler is unavailable", async () => {
  const harness = createHarness();
  const workflow = validWorkflow();

  harness.executionRepository.records.set("execution-unsupported-action", {
    id: "execution-unsupported-action",
    workflowId: workflow.id,
    status: EXECUTION_STATUS.RUNNING,
    statusHistory: [{ status: EXECUTION_STATUS.RUNNING }],
    result: {},
    stats: {},
    logCount: 0,
  });

  harness.executionRepository.findRunning = async () => [
    await harness.executionRepository.findById("execution-unsupported-action"),
  ];

  harness.actionHandler.has = () => false;

  const manager = new ExecutionManager({
    eventBus: harness.eventBus,
    executionRepository: harness.executionRepository,
    actionHandler: harness.actionHandler,
    workflowRepository: {
      findById: async () => workflow,
    },
  });

  const result = await manager.recoverRunning();

  const execution = await manager.get("execution-unsupported-action");

  assert.deepEqual(result.recovered, []);
  assert.deepEqual(result.failed, ["execution-unsupported-action"]);
  assert.equal(execution.status, EXECUTION_STATUS.FAILED);
  assert.match(execution.error, /Unsupported action/);
});

test("continues recovering other executions when one recovery fails", async () => {
  const harness = createHarness();
  const workflow = validWorkflow();

  const executions = [
    {
      id: "execution-bad",
      workflowId: "missing-workflow",
      status: EXECUTION_STATUS.RUNNING,
      statusHistory: [{ status: EXECUTION_STATUS.RUNNING }],
      result: {},
      stats: {},
      logCount: 0,
    },
    {
      id: "execution-good",
      workflowId: workflow.id,
      status: EXECUTION_STATUS.RUNNING,
      statusHistory: [{ status: EXECUTION_STATUS.RUNNING }],
      result: {},
      stats: {},
      logCount: 0,
    },
  ];

  for (const execution of executions) {
    harness.executionRepository.records.set(execution.id, execution);
  }

  harness.executionRepository.findRunning = async () =>
    executions.map(execution => structuredClone(execution));

  const manager = new ExecutionManager({
    eventBus: harness.eventBus,
    executionRepository: harness.executionRepository,
    actionHandler: harness.actionHandler,
    workflowRepository: {
      findById: async id => id === workflow.id ? workflow : undefined,
    },
  });

  const result = await manager.recoverRunning();

  assert.equal(result.found, 2);
  assert.deepEqual(result.recovered, ["execution-good"]);
  assert.deepEqual(result.failed, ["execution-bad"]);
  assert.equal(manager.activeCount, 1);

  await manager.stop("execution-good");
});
