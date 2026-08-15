const pino = require('pino');
const { nodeEnv } = require('../config/env');

const logger = pino({
  level: process.env.LOG_LEVEL || (nodeEnv === 'production' ? 'info' : 'debug'),
  transport:
    nodeEnv === 'production'
      ? undefined // plain JSON to stdout - what a log aggregator (Render logs, Datadog, etc.) wants
      : { target: 'pino-pretty', options: { colorize: true, translateTime: 'HH:MM:ss' } },
});

module.exports = logger;
