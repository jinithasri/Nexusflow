const executionService = require("../services/execution.service");
const { sendSuccess } = require("../utils/response");

const publishEvent = async (req, res) => {
  const { type, data, source } = req.body;

  const result = await executionService.publishEvent({
    type,
    data,
    source,
  });

  return sendSuccess(res, result, {
    statusCode: 202,
    message: "Event accepted",
  });
};

module.exports = { publishEvent };
