require('dotenv').config();
console.log("=================================");
console.log("AI Provider:", process.env.AI_PROVIDER);
console.log("Gemini Model:", process.env.GEMINI_MODEL);
console.log("=================================");
function required(key, fallback = undefined) {
  const value = process.env[key] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

module.exports = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '5000', 10),

  mongodbUri: required('MONGODB_URI'),

  jwt: {
    accessSecret: required('JWT_ACCESS_SECRET'),
    refreshSecret: required('JWT_REFRESH_SECRET'),
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d',
  },

  clientUrl: process.env.CLIENT_URL || 'http://localhost:3000',
  serverUrl: process.env.SERVER_URL || 'http://localhost:5000',
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',

  github: {
    clientId: process.env.GITHUB_CLIENT_ID || '',
    clientSecret: process.env.GITHUB_CLIENT_SECRET || '',
    redirectUri:
      process.env.GITHUB_OAUTH_REDIRECT_URI ||
      `${process.env.SERVER_URL || 'http://localhost:5000'}/api/github/oauth/callback`,
  },

  // 32-byte hex string used for AES-256-GCM encryption of GitHub tokens at rest.
  // Generate with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  encryptionKey: process.env.ENCRYPTION_KEY || '',

  githubWebhookSecret: process.env.GITHUB_WEBHOOK_SECRET || '',

  ai: {
    provider: process.env.AI_PROVIDER || 'openai', // 'openai' | 'gemini'
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-1.5-flash',
    
  },

  embedding: {
    provider: process.env.EMBEDDING_PROVIDER || 'openai', // 'openai' | 'gemini'
    openaiModel: process.env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small',
    geminiModel: process.env.GEMINI_EMBEDDING_MODEL || 'text-embedding-004',
  },

  chroma: {
    url: process.env.CHROMA_URL || 'http://localhost:8000',
    collectionName: process.env.CHROMA_COLLECTION || 'codememory_memories',
  },

  queue: {
    commitAnalysisConcurrency: parseInt(process.env.COMMIT_ANALYSIS_CONCURRENCY || '3', 10),
  },
};
