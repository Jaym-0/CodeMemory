const rateLimit = require('express-rate-limit');

/**
 * IP-based keying (express-rate-limit's default) is wrong for authenticated,
 * expensive endpoints: it under-limits a single abusive user rotating IPs, and
 * over-limits every user behind a shared corporate NAT/VPN. These routes all sit
 * behind requireAuth, so key by the actual user instead.
 */
function createUserRateLimiter({ windowMs, max, message }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => req.user?.id || req.ip,
    message: { success: false, error: { message } },
  });
}

module.exports = { createUserRateLimiter };
