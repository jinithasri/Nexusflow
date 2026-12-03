const { getEventInboxCollection } = require("../../config/database");
const { eventBus } = require("../events/eventBus");

const POLL_INTERVAL_MS = 1000;
const LEASE_DURATION_MS = 30000;
const MAX_RETRY_DELAY_MS = 60000;
const BATCH_SIZE = 10;

let isRunning = false;
let isStopping = false;
let dispatcherPromise = null;

async function claimEvent() {
  const now = new Date();
  const expiredLease = new Date(now.getTime() - LEASE_DURATION_MS);

  const collection = getEventInboxCollection();

  const result = await collection.findOneAndUpdate(
    {
      $or: [
        {
          status: "PENDING",
          nextAttemptAt: { $lte: now },
        },
        {
          status: "PROCESSING",
          lockedAt: { $lte: expiredLease },
        },
      ],
    },
    {
      $set: {
        status: "PROCESSING",
        lockedAt: now,
      },
      $inc: {
        attempts: 1,
      },
    },
    {
      sort: { createdAt: 1 },
      returnDocument: "after",
    }
  );

  return result;
}

async function dispatchEvent(event) {
  const collection = getEventInboxCollection();

  try {
    // Publish the stored event to the existing EventBus.
    eventBus.publish({
      eventId: event.eventId,
      type: event.type,
      data: event.data,
      source: event.source,
      timestamp: event.timestamp,
    });

    // Mark the event as successfully handed to EventBus.
    await collection.updateOne(
      {
        _id: event._id,
        status: "PROCESSING",
      },
      {
        $set: {
          status: "DISPATCHED",
          dispatchedAt: new Date(),
          lockedAt: null,
          lastError: null,
        },
      }
    );
  } catch (error) {
    const delay = Math.min(
      1000 * 2 ** (event.attempts - 1),
      MAX_RETRY_DELAY_MS
    );

    await collection.updateOne(
      {
        _id: event._id,
        status: "PROCESSING",
      },
      {
        $set: {
          status: "PENDING",
          nextAttemptAt: new Date(Date.now() + delay),
          lockedAt: null,
          lastError: error.message,
        },
      }
    );

    throw error;
  }
}

async function processBatch() {
  for (let i = 0; i < BATCH_SIZE; i++) {
    if (isStopping) break;

   const event = await claimEvent();

if (!event) break;

// Shutdown may have started while MongoDB was claiming the event.
if (isStopping) {
  await getEventInboxCollection().updateOne(
    {
      _id: event._id,
      status: "PROCESSING",
    },
    {
      $set: {
        status: "PENDING",
        nextAttemptAt: new Date(),
        lockedAt: null,
      },
    }
  );

  break;
}

try {
  await dispatchEvent(event);
    } catch (error) {
      console.error(
        `Event dispatch failed (${event.eventId}):`,
        error.message
      );
    }
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function startDispatcher() {
  if (isRunning) {
    console.log("Event dispatcher is already running");
    return;
  }

  isRunning = true;
  isStopping = false;

  dispatcherPromise = (async () => {
    console.log("Event dispatcher started");

    while (!isStopping) {
      try {
        await processBatch();
      } catch (error) {
        console.error("Event dispatcher error:", error.message);
      }

      if (!isStopping) {
        await sleep(POLL_INTERVAL_MS);
      }
    }

    isRunning = false;
    dispatcherPromise = null;

    console.log("Event dispatcher stopped");
  })();
}

async function stopDispatcher() {
  if (!isRunning) return;

  isStopping = true;

  if (dispatcherPromise) {
    await dispatcherPromise;
  }
}

module.exports = {
  startDispatcher,
  stopDispatcher,
};