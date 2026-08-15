const connection = require('../config/redis');
const logger = require('./logger');

const DEFAULT_TTL_SECONDS = 60;

async function get(key) {
  try {
    const raw = await connection.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    logger.warn({ err, key }, 'cache read failed - falling through to source');
    return null; // cache is never allowed to be a hard dependency for reads
  }
}

async function set(key, value, ttlSeconds = DEFAULT_TTL_SECONDS) {
  try {
    await connection.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  } catch (err) {
    logger.warn({ err, key }, 'cache write failed - continuing without caching this response');
  }
}

/** Deletes every key matching a prefix - used to invalidate a project's cached data on write. */
async function invalidatePrefix(prefix) {
  try {
    const stream = connection.scanStream({ match: `${prefix}*` });
    const keys = [];
    for await (const batch of stream) keys.push(...batch);
    if (keys.length > 0) await connection.del(...keys);
  } catch (err) {
    logger.warn({ err, prefix }, 'cache invalidation failed');
  }
}

/**
 * Wraps an async data-fetching function with cache-aside logic. Cache failures
 * (Redis down, etc.) fall through to the real fetch rather than erroring the
 * request - caching is a performance optimization, never a hard dependency.
 */
async function withCache(key, ttlSeconds, fetchFn) {
  const cached = await get(key);
  if (cached !== null) return cached;

  const fresh = await fetchFn();
  await set(key, fresh, ttlSeconds);
  return fresh;
}

/** Clears every cache entry derived from a project's data - call after any write that changes it. */
async function invalidateProjectCaches(projectId) {
  await Promise.all([
    invalidatePrefix(`cache:project:${projectId}`),
    invalidatePrefix(`cache:timeline:${projectId}`),
    invalidatePrefix(`cache:depgraph:${projectId}`),
  ]);
}

module.exports = { get, set, invalidatePrefix, invalidateProjectCaches, withCache };
