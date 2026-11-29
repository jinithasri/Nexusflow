const { randomUUID } = require("crypto");
const config = require("../config");

/**
 * In-memory execution store. Logs live in a separate map so execution records
 * stay small. Methods map 1:1 onto MongoDB operations ($push for appendLog,
 * $inc for incrementStats), so swapping in a real database is straightforward.
 */
class InMemoryExecutionRepository {
  #records = new Map();
  #logs = new Map();
  #seq = new Map();

  create(data) {
    const record = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      startedAt: null,
      endedAt: null,
      error: null,
      result: {},
      lastOutcome: null,
      stats: {
        eventsMatched: 0,
        eventsInvalid: 0,
        conditionsMatched: 0,
        conditionsNotMatched: 0,
        conditionsInvalid: 0,
        actionsExecuted: 0,
        actionsFailed: 0,
      },
      ...data,
    };
    this.#records.set(record.id, record);
    this.#logs.set(record.id, []);
    this.#seq.set(record.id, 0);
    return this.findById(record.id);
  }

  findById(id) {
    const record = this.#records.get(id);
    if (!record) return undefined;
    return { ...structuredClone(record), logCount: this.#seq.get(id) };
  }

  // Newest first. filter = { workflowId?, status? }
  findAll(filter = {}) {
    return [...this.#records.values()]
      .filter((r) => !filter.workflowId || r.workflowId === filter.workflowId)
      .filter((r) => !filter.status || r.status === filter.status)
      .map((r) => this.findById(r.id))
      .reverse();
  }

  update(id, patch) {
    const record = this.#records.get(id);
    if (!record) return undefined;
    Object.assign(record, structuredClone(patch));
    return this.findById(id);
  }

  incrementStats(id, delta) {
    const record = this.#records.get(id);
    if (!record) return;
    for (const [key, amount] of Object.entries(delta)) {
      record.stats[key] = (record.stats[key] || 0) + amount;
    }
  }

  appendLog(id, { level, message, meta }) {
    const logs = this.#logs.get(id);
    if (!logs) return;
    const seq = this.#seq.get(id) + 1;
    this.#seq.set(id, seq);
    const entry = { seq, timestamp: new Date().toISOString(), level, message };
    if (meta !== undefined) entry.meta = structuredClone(meta);
    logs.push(entry);
    if (logs.length > config.maxLogsPerExecution) logs.shift(); // cap memory use
  }

  getLogs(id) {
    const logs = this.#logs.get(id);
    return logs ? structuredClone(logs) : undefined;
  }

  clear() {
    this.#records.clear();
    this.#logs.clear();
    this.#seq.clear();
  }
}

module.exports = { InMemoryExecutionRepository, executionRepository: new InMemoryExecutionRepository() };
