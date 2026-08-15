const config = require('./env');

/**
 * Beyond config/env.js's required() (which only checks "is this set"), this
 * checks *shape* - a misconfigured secret should fail loudly at deploy time,
 * not surface as a confusing 500 on a user's first login/GitHub-connect attempt.
 * Call this once from each process entrypoint (server.js, workers/*.js) - never
 * from app.js itself, so requiring the app in tests doesn't trigger production checks.
 */
function validateEnv() {
  const errors = [];

  if (config.jwt.accessSecret.length < 16) {
    errors.push('JWT_ACCESS_SECRET should be at least 16 characters.');
  }
  if (config.jwt.refreshSecret.length < 16) {
    errors.push('JWT_REFRESH_SECRET should be at least 16 characters.');
  }
  if (config.jwt.accessSecret === config.jwt.refreshSecret) {
    errors.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different values.');
  }

  // Buffer.from(..., 'base64') doesn't throw on malformed input - it decodes best-effort -
  // so length is the only reliable signal that the key is well-formed.
  if (Buffer.from(config.encryptionKey, 'base64').length !== 32) {
    errors.push(
      'ENCRYPTION_KEY must be a base64 string that decodes to exactly 32 bytes. Generate with: ' +
        '`openssl rand -base64 32`'
    );
  }

  if (config.nodeEnv === 'production') {
    if (config.clientUrl.includes('localhost')) {
      errors.push('CLIENT_URL still points at localhost in a production environment.');
    }
    if (!config.github.clientId || !config.github.clientSecret) {
      errors.push('GITHUB_CLIENT_ID/GITHUB_CLIENT_SECRET are not set - GitHub connect will fail.');
    }
    if (!config.githubWebhookSecret) {
      errors.push('GITHUB_WEBHOOK_SECRET is not set - incoming webhooks will be rejected.');
    }
    const aiKey =
      config.ai.provider === 'gemini' ? config.ai.geminiApiKey : config.ai.openaiApiKey;
    if (!aiKey) {
      errors.push(`AI_PROVIDER is '${config.ai.provider}' but its API key is not set.`);
    }
  }

  if (errors.length > 0) {
    // eslint-disable-next-line no-console
    console.error('\n[startup] Refusing to start - configuration problems found:\n');
    errors.forEach((e) => console.error(`  - ${e}`));
    console.error('');
    process.exit(1);
  }
}

module.exports = validateEnv;
