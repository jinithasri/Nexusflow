const { EXECUTION_STATUS, TERMINAL_STATUSES } = require("../config/constants");
const { compile } = require("../compiler/ruleCompiler");
const { WorkflowEngine } = require("./workflowEngine");
const { ActionHandler } = require("./actionHandler");
const { eventBus: defaultBus } = require("../events/eventBus");
const { executionRepository: defaultRepo } = require("../repositories/execution.repository");
const { AppError, CompilationError, notFound, conflict } = require("../utils/errors");
const logger = require("../utils/logger");

/**
 * EXECUTION MANAGER: the registry of live executions.
 *   - creates the execution record, compiles, builds + starts an engine
 *   - tracks active engines in a Map so they can be stopped later
 *   - turns engine `hooks` into repository writes (status, logs, stats, result)
 */
class ExecutionManager {
  #active = new Map(); // executionId -> WorkflowEngine

  constructor({ eventBus = defaultBus, executionRepository = defaultRepo, actionHandler = new ActionHandler() } = {}) {
    this.eventBus = eventBus;
    this.repo = executionRepository;
    this.actionHandler = actionHandler;
  }

  // Compile (throws CompilationError -> HTTP 422 if invalid), then run.
  start(workflow) {
    const plan = compile(workflow);

    // Fail fast: every action in the plan must have a registered handler. Otherwise each event
    // would fail at runtime, one log line at a time, while the execution looked healthy.
    const unhandled = Object.values(plan.nodes).filter((n) => n.kind === "action" && !this.actionHandler.has(n.config.action));
    if (unhandled.length > 0) {
      throw new CompilationError(
        unhandled.map((n) => ({ code: "UNSUPPORTED_ACTION", message: `No handler is registered for action "${n.config.action}" (node "${n.id}")`, nodeId: n.id }))
      );
    }

    // A second concurrent run of the same workflow would fire every action twice.
    if (workflow.id && this.hasRunningForWorkflow(workflow.id)) {
      throw conflict("WORKFLOW_ALREADY_RUNNING", `Workflow ${workflow.id} already has a running execution; stop it first`);
    }

    const record = this.repo.create({
      workflowId: workflow.id,
      workflowName: workflow.name,
      status: EXECUTION_STATUS.CREATED,
      statusHistory: [{ status: EXECUTION_STATUS.CREATED, at: new Date().toISOString() }],
    });
    const id = record.id;
    this.#log(id, "info", `Execution created for workflow "${workflow.name}"`);

    this.#setStatus(id, EXECUTION_STATUS.COMPILED);
    this.#log(id, "info", `Workflow compiled: ${plan.summary.triggers} trigger(s), ${plan.summary.conditions} condition(s), ${plan.summary.actions} action(s)`);

    // Everything that can fail while wiring up and starting the engine sits inside the try, so a
    // failure always ends in a FAILED record (never a record stuck in COMPILED) and no leaked engine.
    try {
      const engine = new WorkflowEngine({
        executionId: id,
        plan,
        eventSource$: this.eventBus.events$,
        actionHandler: this.actionHandler,
        hooks: {
          onStatus: (status, extra) => this.#onEngineStatus(id, status, extra),
          onLog: (level, message, meta) => this.#log(id, level, message, meta),
          onStats: (delta) => this.repo.incrementStats(id, delta),
          onOutcome: (summary) => this.repo.update(id, { lastOutcome: summary }),
          onResult: (patch) => this.repo.update(id, { result: { ...this.repo.findById(id).result, ...patch } }),
        },
      });
      this.#active.set(id, engine);
      engine.start();
    } catch (error) {
      this.#active.delete(id);
      this.#onEngineStatus(id, EXECUTION_STATUS.FAILED, { error: error.message });
      throw new AppError(500, "EXECUTION_START_FAILED", error.message);
    }
    return this.repo.findById(id);
  }

  stop(id) {
    const record = this.get(id);
    const engine = this.#active.get(id);
    if (!engine || !engine.stop()) {
      throw conflict("EXECUTION_NOT_RUNNING", `Execution is not running (current status: ${record.status})`);
    }
    return this.repo.findById(id);
  }

  get(id) {
    const record = this.repo.findById(id);
    if (!record) throw notFound("Execution", id);
    return record;
  }

  list(filter) {
    return this.repo.findAll(filter);
  }

  getLogs(id, { level, limit } = {}) {
    this.get(id); // 404 if unknown
    let logs = this.repo.getLogs(id);
    if (level) logs = logs.filter((l) => l.level === level);
    if (limit) logs = logs.slice(-limit);
    return logs;
  }

  hasRunningForWorkflow(workflowId) {
    return this.repo.findAll({ workflowId, status: EXECUTION_STATUS.RUNNING }).length > 0;
  }

  get activeCount() {
    return this.#active.size;
  }

  // Used on server shutdown and in tests.
  stopAll() {
    for (const engine of [...this.#active.values()]) engine.stop();
  }

  #onEngineStatus(id, status, { error } = {}) {
    this.#setStatus(id, status, error);
    if (TERMINAL_STATUSES.includes(status)) {
      this.#active.delete(id); // engine already released its subscription
      this.#log(id, status === EXECUTION_STATUS.FAILED ? "error" : "info",
        `Execution ${status}${error ? `: ${error}` : ""}`);
      logger.info(`Execution ${id} -> ${status}`);
    }
  }

  #setStatus(id, status, error) {
    const now = new Date().toISOString();
    const current = this.repo.findById(id);
    const patch = { status, statusHistory: [...current.statusHistory, { status, at: now }] };
    if (status === EXECUTION_STATUS.RUNNING) patch.startedAt = now;
    if (TERMINAL_STATUSES.includes(status)) patch.endedAt = now;
    if (error) patch.error = error;
    this.repo.update(id, patch);
  }

  #log(id, level, message, meta) {
    this.repo.appendLog(id, { level, message, meta });
  }
}

module.exports = { ExecutionManager, executionManager: new ExecutionManager() };
