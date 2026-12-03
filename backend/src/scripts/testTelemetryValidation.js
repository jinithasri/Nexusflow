
const assert = require("node:assert/strict");
const { validateTelemetry } = require("../services/telemetryService");

console.log("--- Testing telemetry validation independently ---");

const validRecord = {
  deviceId: "device-001",
  sensorType: "temperature",
  value: 28.5,
  unit: "celsius",
  timestamp: new Date().toISOString(),
};

// Valid record
const result = validateTelemetry(validRecord);

assert.equal(result.metadata.deviceId, "device-001");
assert.equal(result.metadata.sensorType, "temperature");
assert.equal(result.value, 28.5);
assert.ok(result.timestamp instanceof Date);

console.log("Valid telemetry record test passed");

// Invalid records
const invalidCases = [
  {
    name: "Missing deviceId",
    record: { ...validRecord, deviceId: "" },
  },
  {
    name: "Missing sensorType",
    record: { ...validRecord, sensorType: "" },
  },
  {
    name: "Missing unit",
    record: { ...validRecord, unit: "" },
  },
  {
    name: "Invalid numeric value",
    record: { ...validRecord, value: NaN },
  },
  {
    name: "Invalid timestamp",
    record: { ...validRecord, timestamp: "invalid-date" },
  },
];

for (const testCase of invalidCases) {
  assert.throws(
    () => validateTelemetry(testCase.record),
    Error,
    `${testCase.name} should be rejected`
  );

  console.log(`${testCase.name} test passed`);
}

console.log("\nAll telemetry validation tests passed!");
