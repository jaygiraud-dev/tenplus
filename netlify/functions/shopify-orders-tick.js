module.exports.handler = require("./_lib/scheduleRun")(require("./shopify-orders").handler);
