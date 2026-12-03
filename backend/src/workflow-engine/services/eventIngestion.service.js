const { getEventInboxCollection } = require("../../config/database");
const { randomUUID } = require("crypto");

// Persist an event before acknowledging it to the API caller.
async function enqueueEvent({ type, data, source }) {
  const event = {
    eventId: randomUUID(),
    type,
    data,
    source: source || "api",
    timestamp: new Date().toISOString(),
  };

  const document = {
    ...event,
    status: "PENDING",
    attempts: 0,
    createdAt: new Date(),
    nextAttemptAt: new Date(),
    lockedAt: null,
    lastError: null,
    dispatchedAt: null,
  };

  await getEventInboxCollection().insertOne(document);

  return {
    event,
    status: document.status,
  };
}

module.exports = {
  enqueueEvent,
};