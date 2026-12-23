const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
  evaluateCondition,
  getPath,
  toNumber,
} = require("../src/workflow-engine/compiler/conditionEvaluator");

test("numeric comparison returns MATCHED", () => {
  const result = evaluateCondition(
    { field: "temperature", operator: ">", value: 75 },
    { temperature: 87 }
  );
  assert.equal(result.outcome, "MATCHED");
});

test("numeric comparison returns NOT_MATCHED", () => {
  const result = evaluateCondition(
    { field: "temperature", operator: ">", value: 75 },
    { temperature: 60 }
  );
  assert.equal(result.outcome, "NOT_MATCHED");
});

test("supports nested object fields", () => {
  const result = evaluateCondition(
    { field: "sensor.temperature", operator: ">=", value: 40 },
    { sensor: { temperature: 45 } }
  );
  assert.equal(result.outcome, "MATCHED");
});

test("missing fields return INVALID_DATA", () => {
  const result = evaluateCondition(
    { field: "temperature", operator: ">", value: 75 },
    { humidity: 60 }
  );
  assert.equal(result.outcome, "INVALID_DATA");
});

test("non-numeric values return INVALID_DATA", () => {
  const result = evaluateCondition(
    { field: "temperature", operator: ">", value: 75 },
    { temperature: "hot" }
  );
  assert.equal(result.outcome, "INVALID_DATA");
});

test("supports strict equality", () => {
  const result = evaluateCondition(
    { field: "temperature", operator: "===", value: 40 },
    { temperature: "40" }
  );
  assert.equal(result.outcome, "NOT_MATCHED");
});

test("supports contains for strings", () => {
  const result = evaluateCondition(
    { field: "message", operator: "contains", value: "critical" },
    { message: "critical temperature" }
  );
  assert.equal(result.outcome, "MATCHED");
});

test("supports exists operator", () => {
  const result = evaluateCondition(
    { field: "temperature", operator: "exists" },
    { temperature: 30 }
  );
  assert.equal(result.outcome, "MATCHED");
});

test("supports array contains", () => {
  const result = evaluateCondition(
    { field: "sensors", operator: "contains", value: "temperature" },
    { sensors: ["temperature", "humidity"] }
  );
  assert.equal(result.outcome, "MATCHED");
});

test("blocks prototype-related paths", () => {
  const result = getPath({}, "__proto__.polluted");
  assert.equal(result.found, false);
});

test("converts numeric strings safely", () => {
  assert.equal(toNumber("45"), 45);
  assert.equal(Number.isNaN(toNumber("hot")), true);
});
