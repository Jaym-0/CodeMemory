const { failure } = require('../utils/apiResponse');
const logger = require('../utils/logger');

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const statusCode = err.statusCode || 500;
  const log = req.log || logger;

  // 5xx are real bugs/outages worth alerting on; 4xx are expected client errors -
  // logging both at 'error' would drown genuine problems in routine validation noise.
  if (statusCode >= 500) {
    log.error({ err, statusCode, path: req.originalUrl }, 'unhandled error');
  } else {
    log.warn({ statusCode, path: req.originalUrl, message: err.message }, 'request error');
  }

  const message = statusCode === 500 ? 'Something went wrong. Please try again.' : err.message;
  return failure(res, statusCode, message);
}

module.exports = errorHandler;
