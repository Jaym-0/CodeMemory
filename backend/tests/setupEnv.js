// Runs before any test file is required. config/env.js validates several vars as
// required() at module-load time (fail-fast in real deployments), which means
// requiring '../app' in a test with no .env file present would throw immediately -
// these are test-only placeholder values, never used to reach real infrastructure.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://placeholder-not-used-in-tests/db';
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret-do-not-use-in-prod';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-do-not-use-in-prod';

// Must decode to exactly 32 bytes via base64 - utils/encryption.js is exercised for
// real in several tests (e.g. encrypt('fake-gh-token')), just never against a real
// GitHub token. Generated the same way the app instructs real users to: openssl rand -base64 32
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || '6LFM7X4iOrDLy62rxyVCC4No0h3lNW5bvVU9KpPDYi8=';

process.env.GITHUB_WEBHOOK_SECRET = process.env.GITHUB_WEBHOOK_SECRET || 'test-webhook-secret';
process.env.CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:3000';
process.env.SERVER_URL = process.env.SERVER_URL || 'http://localhost:5000';

// Real AI/embedding/Redis/Chroma calls are always mocked at the test-file level
// (see the jest.mock() calls in tests/*.test.js) - these values just need to exist
// so config/env.js doesn't throw; they're never used to reach real services.
process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'test-key-unused-mocked';
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
