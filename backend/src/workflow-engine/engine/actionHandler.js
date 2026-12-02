const { SUPPORTED_ACTIONS } = require("../config/constants");

/**
 * ACTION HANDLER: a registry of  actionName -> function(params, ctx).
 * Everything here is SIMULATED (it logs). To add a real integration (email, webhook,
 * Slack) call handler.register("send_email", fn) and add the name to SUPPORTED_ACTIONS.
 *
 * ctx = { executionId, workflowName, event, log(level, msg, meta), setResult(patch) }
 */
const defaultHandlers = {
  // Simulated alert: writes an ALERT line into the execution logs.
  send_alert: async (params, ctx) => {
    const severity = params.severity || "warning";
    const message = params.message || `Alert triggered by workflow "${ctx.workflowName}"`;
    ctx.log("warn", `ALERT [${severity}]: ${message}`, { eventData: ctx.event.data });
    return { delivered: "simulated", severity, message };
  },

  // Records the raw event data in the execution log.
  log_event: async (params, ctx) => {
    ctx.log("info", params.message || "Event logged", { eventData: ctx.event.data });
    return { logged: true };
  },

  // Merges values into the execution's `result` object (visible via GET /api/executions/:id).
  update_result: async (params, ctx) => {
    const patch = { ...(params.values || {}), lastEvent: ctx.event.data, lastUpdatedAt: new Date().toISOString() };
    ctx.setResult(patch);
    return { updated: Object.keys(patch) };
  },
};

class ActionHandler {
  #handlers = new Map();

  constructor(handlers = defaultHandlers) {
    for (const [name, fn] of Object.entries(handlers)) this.register(name, fn);
  }

  register(name, fn) {
    this.#handlers.set(name, fn);
  }

  has(name) {
    return this.#handlers.has(name);
  }

  async run(action, ctx) {
    const fn = this.#handlers.get(action.action);
    if (!fn) throw new Error(`No handler registered for action "${action.action}"`);
    return fn(action.params || {}, ctx);
  }
}

// Fail fast at startup if constants and handlers drift apart.
for (const name of SUPPORTED_ACTIONS) {
  if (!defaultHandlers[name]) throw new Error(`SUPPORTED_ACTIONS lists "${name}" but no default handler exists`);
}

module.exports = { ActionHandler, defaultHandlers };
