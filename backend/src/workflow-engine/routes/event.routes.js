const express = require("express");
const router = express.Router();

const eventController = require("../controllers/event.controller");
const { validateEventBody } = require("../middleware/validation");

router.post("/", validateEventBody, eventController.publishEvent);

module.exports = router;
