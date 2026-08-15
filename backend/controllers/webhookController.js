const crypto = require('crypto');
const Repository = require('../models/Repository');
const Commit = require('../models/Commit');
const { githubWebhookSecret } = require('../config/env');
const { commitAnalysisQueue } = require('../jobs/queues');

function verifySignature(rawBody, signatureHeader) {
  if (!githubWebhookSecret || !signatureHeader) return false;

  const expected =
    'sha256=' + crypto.createHmac('sha256', githubWebhookSecret).update(rawBody).digest('hex');

  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function handleGithubWebhook(req, res) {
  const signature = req.headers['x-hub-signature-256'];
  const event = req.headers['x-github-event'];

  // req.rawBody is populated by the verify() callback on express.json() in app.js
  if (!verifySignature(req.rawBody, signature)) {
    return res.status(401).json({ success: false, error: { message: 'Invalid signature.' } });
  }

  // Always 200 quickly once verified - GitHub disables hooks that time out or 4xx/5xx repeatedly.
  res.status(200).json({ success: true });

  if (event !== 'push') return;

  try {
    const payload = req.body;
    const repository = await Repository.findOne({ fullName: payload.repository?.full_name });
    if (!repository) return; // repo not tracked by any project

    for (const c of payload.commits || []) {
      const existing = await Commit.findOne({ repository: repository._id, sha: c.id });
      if (existing) continue;

      const commitDoc = await Commit.create({
        project: repository.project,
        repository: repository._id,
        sha: c.id,
        message: c.message,
        htmlUrl: c.url,
        author: {
          name: c.author?.name || 'Unknown',
          email: c.author?.email || '',
          githubUsername: c.author?.username || null,
        },
        committedAt: c.timestamp,
        analysisStatus: 'pending',
      });

      // The webhook has no per-request user - use the repo's project owner's stored token.
      const Project = require('../models/Project');
      const project = await Project.findById(repository.project);

      await commitAnalysisQueue.add('analyze-commit', {
        commitId: commitDoc._id.toString(),
        userId: project.owner.toString(),
      });
    }
  } catch (err) {
    // Response already sent - just log. GitHub doesn't need to know about downstream failures.
    console.error('[webhook] failed to process push event:', err.message);
  }
}

module.exports = { handleGithubWebhook };
