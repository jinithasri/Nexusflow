
const assert = require("node:assert/strict");

const { connectDB, closeDB } = require("../config/database");
const {
  getLatestDevices,
  getTelemetryByDevice,
} = require("../services/telemetryService");

const API_URL = "http://localhost:5000/api/devices";

async function testDevices() {
  try {
    await connectDB();

    console.log("\n--- Testing latest devices from MongoDB ---");

    const expectedDevices = await getLatestDevices();

    assert.ok(
      Array.isArray(expectedDevices),
      "Latest devices should be an array"
    );

    const expectedIds = expectedDevices.map(
      (device) => device.deviceId
    );

    assert.equal(
      new Set(expectedIds).size,
      expectedDevices.length,
      "MongoDB results should not contain duplicate devices"
    );

    for (const device of expectedDevices) {
      const latestReading = await getTelemetryByDevice(
        device.deviceId,
        1
      );

      assert.ok(
        latestReading.length > 0,
        `Telemetry should exist for ${device.deviceId}`
      );

      assert.equal(
        new Date(device.timestamp).getTime(),
        new Date(latestReading[0].timestamp).getTime(),
        `Latest timestamp should match for ${device.deviceId}`
      );

      assert.equal(
        device.value,
        latestReading[0].value,
        `Latest value should match for ${device.deviceId}`
      );
    }

    console.log(
      `MongoDB latest readings verified: ${expectedDevices.length} devices`
    );

    console.log("\n--- Testing GET /api/devices ---");

    const response = await fetch(API_URL);

    assert.equal(
      response.status,
      200,
      "Devices API should return HTTP 200"
    );

    const body = await response.json();

    assert.equal(
      body.success,
      true,
      "API response should indicate success"
    );

    assert.ok(
      Array.isArray(body.data),
      "API data should be an array"
    );

    assert.equal(
      body.count,
      body.data.length,
      "API count should match data length"
    );

    const apiIds = body.data.map((device) => device.deviceId);

    assert.equal(
      new Set(apiIds).size,
      body.data.length,
      "API should not return duplicate devices"
    );

    assert.deepEqual(
      [...apiIds].sort(),
      [...expectedIds].sort(),
      "API device IDs should match actual MongoDB devices"
    );

    for (const apiDevice of body.data) {
      const databaseDevice = expectedDevices.find(
        (device) => device.deviceId === apiDevice.deviceId
      );

      assert.ok(
        databaseDevice,
        `Device ${apiDevice.deviceId} should exist in MongoDB`
      );

      assert.equal(apiDevice.value, databaseDevice.value);
      assert.equal(apiDevice.sensorType, databaseDevice.sensorType);
      assert.equal(apiDevice.unit, databaseDevice.unit);

      assert.equal(
        new Date(apiDevice.timestamp).getTime(),
        new Date(databaseDevice.timestamp).getTime()
      );

      assert.ok(
        ["online", "offline"].includes(apiDevice.status),
        `Device ${apiDevice.deviceId} should have valid status`
      );
    }

    console.log(`API returned ${body.count} devices`);
    console.log("API response matches actual MongoDB telemetry");
    console.log("Device status fields verified");
    console.log("All Devices API integration tests passed!");
  } catch (error) {
    console.error("\nDevices integration tests failed:", error.message);
    process.exitCode = 1;
  } finally {
    await closeDB();
  }
}

testDevices();
