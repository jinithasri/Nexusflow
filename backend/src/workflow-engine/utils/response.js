// One place that defines the success envelope, matching what the project already used:
// { status: "success", message?, data? }
const sendSuccess = (res, data, { statusCode = 200, message, meta } = {}) => {
  const body = { status: "success" };
  if (message) body.message = message;
  if (data !== undefined) body.data = data;
  if (meta) body.meta = meta;
  return res.status(statusCode).json(body);
};

module.exports = { sendSuccess };
