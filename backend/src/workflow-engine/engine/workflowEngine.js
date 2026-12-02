const { EXECUTION_STATUS } = require("../config/constants");
const { buildStream } = require("../compiler/ruleCompiler");

/**
 * WORKFLOW ENGINE: runs ONE compiled plan against an event source.
 *
 * It owns the RxJS Subscription (the live connection to the event source) and
 * guarantees it is released on stop, failure, or completion.
 * It does NOT store anything: it reports through `hooks`, which the ExecutionManager implements.
 *
 * hooks = { onStatus(status, {error?}), onLog(level, message, meta?),
 *           onStats(delta), onResult(patch), onOutcome(summary) }
 */

// One plain-data summary per processed event: what the conditions said and what the actions did.
// result: ACTIONS_EXECUTED | ACTIONS_PARTIALLY_FAILED | ACTIONS_FAILED | NOT_MATCHED | INVALID_DATA
function summarizeOutcome(outcome) {
  const failed = outcome.actions.filter((a) => a.status === "FAILED").length;
  let result;
  if (outcome.actions.length > 0) {
    result = failed === 0 ? "ACTIONS_EXECUTED" : failed === outcome.actions.length ? "ACTIONS_FAILED" : "ACTIONS_PARTIALLY_FAILED";
  } else {
    result = outcome.conditions.some((c) => c.outcome === "INVALID_DATA") ? "INVALID_DATA" : "NOT_MATCHED";
  }
  return {
    at: new Date().toISOString(),
    eventType: outcome.event.type,
    result,
    conditions: outcome.conditions.map((c) => ({
      nodeId: c.nodeId,
      outcome: c.outcome,
      actual: c.actual,
      ...(c.reason ? { reason: c.reason } : {}),
    })),
    actions: outcome.actions.map((a) => ({
      nodeId: a.nodeId,
      action: a.action,
      status: a.status,
      ...(a.error ? { error: a.error } : {}),
    })),
  };
}

class WorkflowEngine {
  #subscription = null;
  #started = false;
  #finished = false;

  constructor({ plan, eventSource$, actionHandler, hooks, executionId }) {
    this.plan = plan;
    this.eventSource$ = eventSource$;
    this.actionHandler = actionHandler;
    this.hooks = hooks;
    this.executionId = executionId;
  }

  get isActive() {
    return this.#started && !this.#finished;
  }

  start() {
    if (this.#started) throw new Error("Engine already started");
    this.#started = true;
    const { hooks, plan } = this;

    hooks.onStatus(EXECUTION_STATUS.RUNNING);
    hooks.onLog("info", `Listening for events: ${plan.triggers.map((t) => t.event).join(", ")}`);

    const stream$ = buildStream(plan, this.eventSource$, {
      // Results are recorded HERE, when the action itself finishes, not in the stream's `next`.
      // Reason: stop() unsubscribes the stream, which discards the outcome of an action that is still
      // running. Recording at completion means a started action is never lost from stats and logs.
      executeAction: async (action, event) => {
        try {
          const result = await this.actionHandler.run(action, {
            executionId: this.executionId,
            workflowName: plan.workflowName,
            event,
            log: (level, message, meta) => hooks.onLog(level, message, { nodeId: action.nodeId, ...meta }),
            setResult: (patch) => hooks.onResult(patch),
          });
          hooks.onStats({ actionsExecuted: 1 });
          hooks.onLog("info", `Action "${action.action}" (${action.nodeId}) executed${this.#finished ? " (finished after the execution ended)" : ""}`, { nodeId: action.nodeId });
          return result;
        } catch (error) {
          hooks.onStats({ actionsFailed: 1 });
          hooks.onLog("error", `Action "${action.action}" (${action.nodeId}) failed: ${error?.message ?? error}`, { nodeId: action.nodeId });
          throw error; // the stream turns this into a FAILED action record and keeps running
        }
      },

      onEvent: (event, trigger) => {
        hooks.onStats({ eventsMatched: 1 });
        hooks.onLog("info", `Event "${event.type}" received by trigger ${trigger.nodeId}`, { eventData: event.data });
      },

      onInvalidEvent: (event, reason) => {
        hooks.onStats({ eventsInvalid: 1 });
        hooks.onLog("warn", `Invalid event dropped: ${reason}`, { eventType: event.type });
      },

      onEvaluated: (event, trigger, evaluation) => this.#logEvaluation(evaluation),
    });

    this.#subscription = stream$.subscribe({
      next: (outcome) => hooks.onOutcome?.(summarizeOutcome(outcome)),
      error: (error) => this.#finish(EXECUTION_STATUS.FAILED, error),
      complete: () => this.#finish(EXECUTION_STATUS.COMPLETED),
    });
    // A finite source may already have completed synchronously inside subscribe().
    if (this.#finished) this.#subscription.unsubscribe();
  }

  stop() {
    if (!this.isActive) return false;
    this.#finish(EXECUTION_STATUS.STOPPED);
    return true;
  }

  #logEvaluation({ conditions, actions }) {
    const { hooks } = this;
    for (const c of conditions) {
      const text = `${c.field} ${c.operator} ${c.operator === "exists" ? "" : c.value}`.trim();
      if (c.outcome === "MATCHED") {
        hooks.onStats({ conditionsMatched: 1 });
        hooks.onLog("info", `Condition ${c.nodeId} MATCHED (${text}; actual=${JSON.stringify(c.actual)})`, { nodeId: c.nodeId });
      } else if (c.outcome === "NOT_MATCHED") {
        hooks.onStats({ conditionsNotMatched: 1 });
        hooks.onLog("info", `Condition ${c.nodeId} not matched (${text}; actual=${JSON.stringify(c.actual)})`, { nodeId: c.nodeId });
      } else {
        hooks.onStats({ conditionsInvalid: 1 });
        hooks.onLog("warn", `Condition ${c.nodeId} skipped: ${c.reason}`, { nodeId: c.nodeId });
      }
    }
    if (actions.length === 0) hooks.onLog("info", "No actions to run for this event (actions skipped)");
  }

  // Single exit point: guarantees the subscription is released exactly once.
  #finish(status, error) {
    if (this.#finished) return;
    this.#finished = true;
    this.#subscription?.unsubscribe();
    this.#subscription = null;
    this.hooks.onStatus(status, { error: error ? error.message ?? String(error) : undefined });
  }
}

module.exports = { WorkflowEngine, summarizeOutcome };
