const IORedis = require('ioredis');
const { redisUrl, nodeEnv } = require('../config/env');

// BullMQ requires maxRetriesPerRequest: null on the connection it's given.
// lazyConnect in test: without it, simply requiring this module (which now happens
// at app.js load time for the readiness check, not just via BullMQ) would immediately
// open a real socket and start ioredis's retry-with-backoff loop against a Redis that
// isn't running in CI/test - noisy logs and a lingering handle Jest has to wait out.
// With lazyConnect, no connection is attempted until the first real command is issued.
const connection = new IORedis(redisUrl, {
  maxRetriesPerRequest: null,
  lazyConnect: nodeEnv === 'test',
  // In test, a cached-endpoint test (see utils/cache.js) still triggers one real
  // command attempt on first use. Without this, ioredis's default backoff retry
  // would keep reconnecting in the background indefinitely, leaving an open handle
  // Jest waits on. One failed attempt is enough to fall through to the uncached path.
  retryStrategy: nodeEnv === 'test' ? () => null : undefined,
});

connection.on('error', (err) => {
  console.error('[redis] connection error:', err.message);
});

module.exports = connection;
