const axios = require('axios');
const { ai: aiConfig } = require('../config/env');

class AiServiceError extends Error {
  constructor(message, statusCode = 502) {
    super(message);
    this.statusCode = statusCode;
  }
}

const SYSTEM_PROMPT = `You are a senior software engineer explaining a git commit to a teammate who has never seen it.
You will be given the commit message, author, and a diff (patches truncated for length).
Respond ONLY with a JSON object matching exactly this shape, no markdown fences, no prose outside the JSON:
{
  "explanation": "1-3 sentences, plain language, what actually changed",
  "reason": "1-2 sentences, the most likely reason this change was made, inferred from the message/diff",
  "impact": "1-2 sentences, what parts of the system this could affect",
  "relatedModules": ["short module or area names, e.g. 'auth', 'payments', 'db-layer'"],
  "risks": ["short bullet-style risk phrases, empty array if genuinely low-risk"]
}
Never invent specifics that aren't supported by the diff or message. If the diff is trivial (e.g. a version bump, formatting), say so plainly and keep risks empty.`;

function buildUserPrompt(commit) {
  const fileSummaries = commit.files
    .map((f) => `--- ${f.path} (${f.status}, +${f.additions}/-${f.deletions}) ---\n${f.patch}`)
    .join('\n\n');

  return `Commit message: ${commit.message}
Author: ${commit.author.name}
Files changed: ${commit.files.length}

${fileSummaries || '(no diff available - likely a binary change or merge commit)'}`;
}

function parseJsonResponse(raw) {
  const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/```$/, '');
  try {
    const parsed = JSON.parse(cleaned);
    return {
      explanation: parsed.explanation || '',
      reason: parsed.reason || '',
      impact: parsed.impact || '',
      relatedModules: Array.isArray(parsed.relatedModules) ? parsed.relatedModules : [],
      risks: Array.isArray(parsed.risks) ? parsed.risks : [],
    };
  } catch {
    throw new AiServiceError('AI response was not valid JSON.', 502);
  }
}

async function callOpenAI(userPrompt) {
  if (!aiConfig.openaiApiKey) {
    throw new AiServiceError('OPENAI_API_KEY is not configured.', 500);
  }
  const { data } = await axios.post(
    'https://api.openai.com/v1/chat/completions',
    {
      model: aiConfig.openaiModel,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.2,
      response_format: { type: 'json_object' },
    },
    {
      headers: { Authorization: `Bearer ${aiConfig.openaiApiKey}` },
      timeout: 30000,
    }
  );
  return data.choices[0].message.content;
}

async function callGemini(userPrompt) {
  if (!aiConfig.geminiApiKey) {
    throw new AiServiceError('GEMINI_API_KEY is not configured.', 500);
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${aiConfig.geminiModel}:generateContent?key=${aiConfig.geminiApiKey}`;
  console.log("URL:", url);
console.log("Model:", aiConfig.geminiModel);
  const { data } = await axios.post(
    url,
    {
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
    },
    { timeout: 30000 }
  );
  return data.candidates[0].content.parts[0].text;
}

/**
 * commit: { message, author: { name }, files: [{ path, status, additions, deletions, patch }] }
 * Returns { explanation, reason, impact, relatedModules, risks }
 */
async function analyzeCommit(commit) {
  const userPrompt = buildUserPrompt(commit);

  let raw;
  try {
    raw = aiConfig.provider === 'gemini' ? await callGemini(userPrompt) : await callOpenAI(userPrompt);
  } catch (err) {
    if (err instanceof AiServiceError) throw err;
    console.log("========== GEMINI ERROR ==========");
    console.dir(err.response?.data, { depth: null });
    console.log("==================================");

    throw new AiServiceError(
      `AI provider request failed: ${err.response?.data?.error?.message || err.message}`
    );
  }

  return parseJsonResponse(raw);
}

/**
 * memories: [{ index, summary, explanation, citationLabel }]
 * Builds a numbered context block and asks the model to answer using ONLY that
 * context, citing sources by their [n] index. This is the hallucination guardrail
 * required by the spec - enforced by instruction + the caller re-attaching real
 * citation objects for whichever [n] markers actually appear in the answer.
 */
const RAG_SYSTEM_PROMPT = `You are CodeMemory AI, answering questions about a specific software project using only the retrieved memories provided to you.
Rules:
- Use ONLY the numbered context below. Do not use outside knowledge about this project.
- Cite every factual claim with the matching [n] marker(s), e.g. "Authentication was reworked to use JWT [2]."
- If the context doesn't contain enough information to answer, say so plainly instead of guessing. Do not fabricate commits, files, or reasoning that aren't in the context.
- Be concise. Prefer a few well-cited sentences over a long essay.`;

function buildRagUserPrompt(question, memories) {
  const context = memories
    .map((m) => `[${m.index}] ${m.summary}\n${m.explanation}`)
    .join('\n\n');
  return `Context:\n${context}\n\nQuestion: ${question}`;
}

async function ragAnswer(question, memories) {
  const userPrompt = buildRagUserPrompt(question, memories);

  let raw;
  try {
    if (aiConfig.provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${aiConfig.geminiModel}:generateContent?key=${aiConfig.geminiApiKey}`;
      const { data } = await axios.post(
        url,
        {
          systemInstruction: { parts: [{ text: RAG_SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { temperature: 0.1 },
        },
        { timeout: 30000 }
      );
      raw = data.candidates[0].content.parts[0].text;
    } else {
      if (!aiConfig.openaiApiKey) throw new AiServiceError('OPENAI_API_KEY is not configured.', 500);
      const { data } = await axios.post(
        'https://api.openai.com/v1/chat/completions',
        {
          model: aiConfig.openaiModel,
          messages: [
            { role: 'system', content: RAG_SYSTEM_PROMPT },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.1,
        },
        { headers: { Authorization: `Bearer ${aiConfig.openaiApiKey}` }, timeout: 30000 }
      );
      raw = data.choices[0].message.content;
    }
  } catch (err) {
    if (err instanceof AiServiceError) throw err;
    throw new AiServiceError(
      `AI provider request failed: ${err.response?.data?.error?.message || err.message}`
    );
  }

  return raw.trim();
}

/**
 * Generic text-generation helper for documentation/architecture prompts - simpler
 * than analyzeCommit/ragAnswer since callers here just want prose back, not JSON.
 */
async function generateText(systemPrompt, userPrompt, { temperature = 0.3 } = {}) {
  try {
    if (aiConfig.provider === 'gemini') {
      if (!aiConfig.geminiApiKey) throw new AiServiceError('GEMINI_API_KEY is not configured.', 500);
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${aiConfig.geminiModel}:generateContent?key=${aiConfig.geminiApiKey}`;
      const { data } = await axios.post(
        url,
        {
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { temperature },
        },
        { timeout: 40000 }
      );
      return data.candidates[0].content.parts[0].text.trim();
    }

    if (!aiConfig.openaiApiKey) throw new AiServiceError('OPENAI_API_KEY is not configured.', 500);
    const { data } = await axios.post(
      'https://api.openai.com/v1/chat/completions',
      {
        model: aiConfig.openaiModel,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature,
      },
      { headers: { Authorization: `Bearer ${aiConfig.openaiApiKey}` }, timeout: 40000 }
    );
    return data.choices[0].message.content.trim();
  } catch (err) {
    if (err instanceof AiServiceError) throw err;
    throw new AiServiceError(
      `AI provider request failed: ${err.response?.data?.error?.message || err.message}`
    );
  }
}

module.exports = { AiServiceError, analyzeCommit, ragAnswer, generateText };
