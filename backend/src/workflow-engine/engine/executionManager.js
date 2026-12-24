
const { EXECUTION_STATUS, TERMINAL_STATUSES } = require("../config/constants");
const { compile } = require("../compiler/ruleCompiler");
const { WorkflowEngine } = require("./workflowEngine");
const { ActionHandler } = require("./actionHandler");
const { eventBus: defaultBus } = require("../events/eventBus");
const {
  executionRepository: defaultRepo,
} = require("../repositories/execution.repository");
const {
  AppError,
  CompilationError,
  notFound,
  conflict,
} = require("../utils/errors");
const logger = require("../utils/logger");
const {
  workflowRepository: defaultWorkflowRepo,
} = require("../repositories/workflow.repository");
class ExecutionManager {
  #active = new Map();
  #activeWorkflows = new Map();
  #startingWorkflows = new Set();
  #writeQueues = new Map();
  #writeErrors = new Map();

 constructor({
  eventBus = defaultBus,
  executionRepository = defaultRepo,
  actionHandler = new ActionHandler(),
  workflowRepository = defaultWorkflowRepo,
} = {}) {
  this.eventBus = eventBus;
  this.repo = executionRepository;
  this.actionHandler = actionHandler;
  this.workflowRepo = workflowRepository;
}
  // Serialize database writes for each execution.
  #enqueue(id, operation) {
    const previous = this.#writeQueues.get(id) || Promise.resolve();

    const next = previous
      .catch(() => {})
      .then(operation);

    this.#writeQueues.set(id, next);

    next.catch((error) => {
      this.#writeErrors.set(id, error);
      logger.error(
        `Execution persistence error (${id}): ${error.stack || error.message}`
      );
    });

    return next;
  }

  async #flush(id) {
    try {
      await (this.#writeQueues.get(id) || Promise.resolve());
    } catch (error) {
      this.#writeErrors.delete(id);
      throw new AppError(
        500,
        "EXECUTION_PERSISTENCE_FAILED",
        error.message
      );
    }

    const error = this.#writeErrors.get(id);

    if (error) {
      this.#writeErrors.delete(id);
      throw new AppError(
        500,
        "EXECUTION_PERSISTENCE_FAILED",
        error.message
      );
    }
  }

  async flushAll() {
    await Promise.all(
      [...this.#writeQueues.keys()].map((id) => this.#flush(id))
    );
  }

  // Start a workflow execution.
  async start(workflow) {
    const plan = compile(workflow);

    const unhandled = Object.values(plan.nodes).filter(
      (node) =>
        node.kind === "action" &&
        !this.actionHandler.has(node.config.action)
    );

    if (unhandled.length > 0) {
      throw new CompilationError(
        unhandled.map((node) => ({
          code: "UNSUPPORTED_ACTION",
          message: `No handler is registered for action "${node.config.action}" (node "${node.id}")`,
          nodeId: node.id,
        }))
      );
    }

    const workflowId = workflow.id;

    // Prevent simultaneous starts of the same workflow.
    if (
      workflowId &&
      (this.hasRunningForWorkflow(workflowId) ||
        this.#startingWorkflows.has(workflowId))
    ) {
      throw conflict(
        "WORKFLOW_ALREADY_RUNNING",
        `Workflow ${workflowId} already has a running or starting execution`
      );
    }

    if (workflowId) {
      this.#startingWorkflows.add(workflowId);
    }

    let id;

    try {
      const record = await this.repo.create({
        workflowId,
        workflowName: workflow.name,
        status: EXECUTION_STATUS.CREATED,
        statusHistory: [
          {
            status: EXECUTION_STATUS.CREATED,
            at: new Date().toISOString(),
          },
        ],
      });

      id = record.id;

      // Complete initial writes before starting the live engine.
      await this.#log(
        id,
        "info",
        `Execution created for workflow "${workflow.name}"`
      );

      await this.#setStatus(id, EXECUTION_STATUS.COMPILED);

      await this.#log(
        id,
        "info",
        `Workflow compiled: ${plan.summary.triggers} trigger(s), ${plan.summary.conditions} condition(s), ${plan.summary.actions} action(s)`
      );

      const engine = new WorkflowEngine({
        executionId: id,
        plan,
        eventSource$: this.eventBus.events$,
        actionHandler: this.actionHandler,
        hooks: {
          onStatus: (status, extra) =>
            this.#onEngineStatus(id, status, extra),

          onLog: (level, message, meta) =>
            this.#log(id, level, message, meta),

          onStats: (delta) =>
            this.#enqueue(id, () =>
              this.repo.incrementStats(id, delta)
            ),

          onOutcome: (summary) =>
            this.#enqueue(id, () =>
              this.repo.update(id, { lastOutcome: summary })
            ),

          onResult: (patch) =>
            this.#enqueue(id, async () => {
              const current = await this.repo.findById(id);
              if (!current) return;

              await this.repo.update(id, {
                result: {
                  ...current.result,
                  ...patch,
                },
              });
            }),
        },
      });

      this.#active.set(id, engine);

      if (workflowId) {
        this.#activeWorkflows.set(id, workflowId);
      }

      engine.start();

      await this.#flush(id);

      return await this.repo.findById(id);
    } catch (error) {
      if (id) {
        this.#active.delete(id);
        this.#activeWorkflows.delete(id);

        this.#onEngineStatus(id, EXECUTION_STATUS.FAILED, {
          error: error.message,
        });

        try {
          await this.#flush(id);
        } catch (persistenceError) {
          logger.error(
            `Could not persist failed execution ${id}: ${persistenceError.message}`
          );
        }
      }

      if (error instanceof AppError || error instanceof CompilationError) {
        throw error;
      }

      throw new AppError(
        500,
        "EXECUTION_START_FAILED",
        error.message
      );
    } finally {
      if (workflowId) {
        this.#startingWorkflows.delete(workflowId);
      }
    }
  }

  // Stop a running execution.
  async stop(id) {
    const record = await this.get(id);
    const engine = this.#active.get(id);

    if (!engine || !engine.stop()) {
      throw conflict(
        "EXECUTION_NOT_RUNNING",
        `Execution is not running (current status: ${record.status})`
      );
    }

    await this.#flush(id);

    return await this.repo.findById(id);
  }

  // Get one execution.
  async get(id) {
    await this.#flush(id);

    const record = await this.repo.findById(id);

    if (!record) {
      throw notFound("Execution", id);
    }

    return record;
  }

  // List executions.
  async list(filter) {
    await this.flushAll();
    return await this.repo.findAll(filter);
  }

  // Get execution logs.
  async getLogs(id, { level, limit } = {}) {
    await this.get(id);

    let logs = await this.repo.getLogs(id);

    if (level) {
      logs = logs.filter((log) => log.level === level);
    }

    if (limit) {
      logs = logs.slice(-limit);
    }

    return logs;
  }

  // Check live executions.
  hasRunningForWorkflow(workflowId) {
    for (const activeWorkflowId of this.#activeWorkflows.values()) {
      if (activeWorkflowId === workflowId) {
        return true;
      }
    }

    return false;
  }

  get activeCount() {
    return this.#active.size;
  }

  // Stop all engines during server shutdown.
  async stopAll() {
    for (const engine of [...this.#active.values()]) {
      engine.stop();
    }

    await this.flushAll();
  }

  async recoverRunning() {
  const executions = await this.repo.findRunning();

  logger.info(`Found ${executions.length} running execution(s) to recover`);

  const recovered = [];
  const failed = [];

  for (const execution of executions) {
    const id = execution.id;

    try {
      // Prevent duplicate recovery.
      if (this.#active.has(id)) continue;

      // Retrieve the original workflow.
      const workflow = await this.workflowRepo.findById(
  execution.workflowId
);
      if (!workflow) {
        throw new Error(
          `Workflow ${execution.workflowId} not found`
        );
      }

      // Recompile the saved workflow.
      const plan = compile(workflow);

      // Verify that all actions still have registered handlers.
      const unhandled = Object.values(plan.nodes).filter(
        (node) =>
          node.kind === "action" &&
          !this.actionHandler.has(node.config.action)
      );

      if (unhandled.length > 0) {
        throw new Error(
          `Unsupported action(s): ${unhandled
            .map((node) => node.config.action)
            .join(", ")}`
        );
      }

      // Rebuild the engine using the EXISTING execution ID.
      const engine = new WorkflowEngine({
        executionId: id,
        plan,
        eventSource$: this.eventBus.events$,
        actionHandler: this.actionHandler,
        hooks: {
          onStatus: (status, extra) =>
            this.#onEngineStatus(id, status, extra),

          onLog: (level, message, meta) =>
            this.#log(id, level, message, meta),

          onStats: (delta) =>
            this.#enqueue(id, () =>
              this.repo.incrementStats(id, delta)
            ),

          onOutcome: (summary) =>
            this.#enqueue(id, () =>
              this.repo.update(id, { lastOutcome: summary })
            ),

          onResult: (patch) =>
            this.#enqueue(id, async () => {
              const current = await this.repo.findById(id);
              if (!current) return;

              await this.repo.update(id, {
                result: { ...current.result, ...patch },
              });
            }),
        },
      });

      this.#active.set(id, engine);
      this.#activeWorkflows.set(id, execution.workflowId);

      engine.start();

      await this.#flush(id);

      recovered.push(id);

      logger.info(`Recovered execution ${id}`);
    } catch (error) {
      failed.push(id);

      logger.error(
        `Could not recover execution ${id}: ${error.message}`
      );

      this.#onEngineStatus(id, EXECUTION_STATUS.FAILED, {
        error: `Recovery failed: ${error.message}`,
      });

      await this.#flush(id);
    }
  }

  return {
    found: executions.length,
    recovered,
    failed,
  };
}

  #onEngineStatus(id, status, { error } = {}) {
    if (TERMINAL_STATUSES.includes(status)) {
      this.#active.delete(id);
      this.#activeWorkflows.delete(id);
    }

    this.#enqueue(id, async () => {
      await this.#setStatus(id, status, error);

      if (TERMINAL_STATUSES.includes(status)) {
        await this.repo.appendLog(id, {
          level:
            status === EXECUTION_STATUS.FAILED ? "error" : "info",
          message: `Execution ${status}${error ? `: ${error}` : ""}`,
        });

        logger.info(`Execution ${id} -> ${status}`);
      }
    });
  }

  async #setStatus(id, status, error) {
    const now = new Date().toISOString();
    const current = await this.repo.findById(id);

    if (!current) return;

    const patch = {
      status,
      statusHistory: [
        ...current.statusHistory,
        { status, at: now },
      ],
    };

    if (status === EXECUTION_STATUS.RUNNING) {
      patch.startedAt = now;
    }

    if (TERMINAL_STATUSES.includes(status)) {
      patch.endedAt = now;
    }

    if (error) {
      patch.error = error;
    }

    await this.repo.update(id, patch);
  }

  #log(id, level, message, meta) {
    return this.#enqueue(id, () =>
      this.repo.appendLog(id, { level, message, meta })
    );
  }
}

module.exports = {
  ExecutionManager,
  executionManager: new ExecutionManager(),
};
