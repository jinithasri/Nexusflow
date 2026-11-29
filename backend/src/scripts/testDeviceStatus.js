
const assert = require("node:assert/strict");

const {
  getDeviceStatus,
  getOnlineThresholdMs,
} = require("../services/telemetryService");

function withThreshold(value, test) {
  const originalValue = process.env.DEVICE_ONLINE_THRESHOLD_MS;

  if (value === undefined) {
    delete process.env.DEVICE_ONLINE_THRESHOLD_MS;
  } else {
    process.env.DEVICE_ONLINE_THRESHOLD_MS = value;
  }

  try {
    test();
  } finally {
    if (originalValue === undefined) {
      delete process.env.DEVICE_ONLINE_THRESHOLD_MS;
    } else {
      process.env.DEVICE_ONLINE_THRESHOLD_MS = originalValue;
    }
  }
}

const now = Date.now();
const fiveMinutes = 5 * 60 * 1000;

console.log("--- Testing device status logic ---");

// Default threshold
withThreshold(undefined, () => {
  assert.equal(getOnlineThresholdMs(), fiveMinutes);
});

// Custom valid threshold
withThreshold("120000", () => {
  assert.equal(getOnlineThresholdMs(), 120000);

  assert.equal(
    getDeviceStatus(new Date(now - 60000), now),
    "online"
  );

  assert.equal(
    getDeviceStatus(new Date(now - 180000), now),
    "offline"
  );
});

// Invalid configuration falls back to 5 minutes
for (const invalidValue of ["abc", "0", "-100", "Infinity", ""]) {
  withThreshold(invalidValue, () => {
    assert.equal(
      getOnlineThresholdMs(),
      fiveMinutes,
      `Expected fallback for invalid value: "${invalidValue}"`
    );
  });
}

// Status boundary and timestamp cases
withThreshold(undefined, () => {
  assert.equal(
    getDeviceStatus(new Date(now - 4 * 60 * 1000), now),
    "online"
  );

  assert.equal(
    getDeviceStatus(new Date(now - fiveMinutes), now),
    "online"
  );

  assert.equal(
    getDeviceStatus(new Date(now - 6 * 60 * 1000), now),
    "offline"
  );

  // Future timestamps must be offline
  assert.equal(
    getDeviceStatus(new Date(now + 60000), now),
    "offline"
  );

  // Invalid timestamps must be offline
  assert.equal(
    getDeviceStatus("invalid-timestamp", now),
    "offline"
  );
});

console.log("All device status unit tests passed!");
