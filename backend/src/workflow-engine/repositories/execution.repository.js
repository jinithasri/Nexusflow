
const { randomUUID } = require("crypto");
const config = require("../config");
const { getDatabase } = require("../../config/database");

const EXECUTIONS_COLLECTION = "executions";
const LOGS_COLLECTION = "execution_logs";

const getExecutions = () =>
  getDatabase().collection(EXECUTIONS_COLLECTION);

const getLogsCollection = () =>
  getDatabase().collection(LOGS_COLLECTION);

class MongoExecutionRepository {
  async create(data) {
    const record = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      startedAt: null,
      endedAt: null,
      error: null,
      result: {},
      lastOutcome: null,
      logCount: 0,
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

    await getExecutions().insertOne(record);
    return structuredClone(record);
  }

  async findById(id) {
    const record = await getExecutions().findOne({ id });
    return record ? structuredClone(record) : undefined;
  }

  async findAll(filter = {}) {
    const query = {};

    if (filter.workflowId) query.workflowId = filter.workflowId;
    if (filter.status) query.status = filter.status;

    return getExecutions()
      .find(query)
      .sort({ createdAt: -1 })
      .toArray();
  }

  async findRunning() {
  return getExecutions()
    .find({ status: "RUNNING" })
    .sort({ createdAt: 1 })
    .toArray();
}
  async update(id, patch) {
    const updateData = {};

    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined && key !== "id" && key !== "_id") {
        updateData[key] = structuredClone(value);
      }
    }

    if (!Object.keys(updateData).length) {
      return this.findById(id);
    }

    const result = await getExecutions().updateOne(
      { id },
      { $set: updateData }
    );

    if (result.matchedCount === 0) return undefined;

    return this.findById(id);
  }

  async incrementStats(id, delta) {
    const increments = {};

    for (const [key, amount] of Object.entries(delta)) {
      increments[`stats.${key}`] = amount;
    }

    if (!Object.keys(increments).length) return;

    await getExecutions().updateOne(
      { id },
      { $inc: increments }
    );
  }

  async appendLog(id, { level, message, meta }) {
    const record = await getExecutions().findOneAndUpdate(
      { id },
      { $inc: { logCount: 1 } },
      {
        returnDocument: "after",
        includeResultMetadata: false,
      }
    );

    if (!record) return undefined;

    const entry = {
      executionId: id,
      seq: record.logCount,
      timestamp: new Date().toISOString(),
      level,
      message,
    };

    if (meta !== undefined) {
      entry.meta = structuredClone(meta);
    }

    await getLogsCollection().insertOne(entry);

    const maxLogs = config.maxLogsPerExecution;

    if (Number.isInteger(maxLogs) && maxLogs > 0) {
      const oldestAllowed = record.logCount - maxLogs;

      if (oldestAllowed > 0) {
        await getLogsCollection().deleteMany({
          executionId: id,
          seq: { $lte: oldestAllowed },
        });
      }
    }

    return entry;
  }

  async getLogs(id) {
    const record = await this.findById(id);

    if (!record) return undefined;

    return getLogsCollection()
      .find({ executionId: id })
      .sort({ seq: 1 })
      .toArray();
  }

  async clear() {
    await getExecutions().deleteMany({});
    await getLogsCollection().deleteMany({});
  }
}

module.exports = {
  MongoExecutionRepository,
  executionRepository: new MongoExecutionRepository(),
};
