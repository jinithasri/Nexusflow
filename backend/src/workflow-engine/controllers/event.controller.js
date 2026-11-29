const executionService = require("../services/execution.service");
const { sendSuccess } = require("../utils/response");

// 202 Accepted: the event was handed to the bus; processing is asynchronous.
const publishEvent = (req, res) => {
  const { type, data, source } = req.body;
  return sendSuccess(res, executionService.publishEvent({ type, data, source }), {
    statusCode: 202,
    message: "Event accepted",
  });
};

module.exports = { publishEvent };
