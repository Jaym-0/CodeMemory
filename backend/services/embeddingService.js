const axios = require('axios');
const { embedding: embeddingConfig, ai: aiConfig } = require('../config/env');

class EmbeddingError extends Error {
  constructor(message, statusCode = 502) {
    super(message);
    this.statusCode = statusCode;
  }
}

async function embedWithOpenAI(text) {
  if (!aiConfig.openaiApiKey) {
    throw new EmbeddingError('OPENAI_API_KEY is not configured.', 500);
  }
  const { data } = await axios.post(
    'https://api.openai.com/v1/embeddings',
    { model: embeddingConfig.openaiModel, input: text },
    { headers: { Authorization: `Bearer ${aiConfig.openaiApiKey}` }, timeout: 20000 }
  );
  return data.data[0].embedding;
}

async function embedWithGemini(text) {
  if (!aiConfig.geminiApiKey) {
    throw new EmbeddingError('GEMINI_API_KEY is not configured.', 500);
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${embeddingConfig.geminiModel}:embedContent?key=${aiConfig.geminiApiKey}`;
  const { data } = await axios.post(
    url,
    { model: `models/${embeddingConfig.geminiModel}`, content: { parts: [{ text }] } },
    { timeout: 20000 }
  );
  return data.embedding.values;
}

/** Returns a plain number[] embedding vector for the given text. */
async function generateEmbedding(text) {
  const trimmed = text.slice(0, 8000); // stay well under any provider's token limit
  try {
    return embeddingConfig.provider === 'gemini'
      ? await embedWithGemini(trimmed)
      : await embedWithOpenAI(trimmed);
  } catch (err) {
    if (err instanceof EmbeddingError) throw err;
    throw new EmbeddingError(
      `Embedding request failed: ${err.response?.data?.error?.message || err.message}`
    );
  }
}

function currentModelName() {
  return embeddingConfig.provider === 'gemini' ? embeddingConfig.geminiModel : embeddingConfig.openaiModel;
}

module.exports = { EmbeddingError, generateEmbedding, currentModelName };
