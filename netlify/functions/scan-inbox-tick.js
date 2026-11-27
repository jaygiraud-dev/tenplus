module.exports.handler = require("./_lib/scheduleRun")(require("./scan-inbox").handler);
