const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');

const { clientUrl } = require('./config/env');
const connection = require('./config/redis');
const requestContext = require('./middleware/requestContext');
const authRoutes = require('./routes/authRoutes');
const githubAuthRoutes = require('./routes/githubAuthRoutes');
const projectRoutes = require('./routes/projectRoutes');
const commitRoutes = require('./routes/commitRoutes');
const webhookRoutes = require('./routes/webhookRoutes');
const memoryRoutes = require('./routes/memoryRoutes');
const chatRoutes = require('./routes/chatRoutes');
const timelineRoutes = require('./routes/timelineRoutes');
const dependencyRoutes = require('./routes/dependencyRoutes');
const documentationRoutes = require('./routes/documentationRoutes');
const searchRoutes = require('./routes/searchRoutes');
const errorHandler = require('./middleware/errorHandler');

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: clientUrl,
    credentials: true,
  })
);
// `verify` stashes the raw request body on req.rawBody, needed to check GitHub's
// HMAC webhook signature - JSON.stringify(req.body) is NOT guaranteed to match the
// original bytes GitHub signed, so we can't reconstruct it after express.json() parses it.
app.use(
  express.json({
    limit: '2mb',
    verify: (req, res, buf) => {
      req.rawBody = buf;
    },
  })
);
app.use(cookieParser());
app.use(requestContext); // assigns req.id/req.log and logs one structured line per completed request

// Global rate limit; auth routes and several expensive endpoints layer stricter ones on top
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

// Liveness: "is the process up". Used by simple uptime checks / load balancer health checks.
app.get('/api/health', (req, res) => {
  res.json({ success: true, data: { status: 'ok', uptime: process.uptime() } });
});

// Readiness: "is the process able to actually serve traffic". Checks the dependencies
// the app cannot function without. Render/most orchestrators can be pointed at this
// instead of /health to avoid routing traffic to an instance that's up but can't reach Mongo.
app.get('/api/health/ready', async (req, res) => {
  const checks = {};

  checks.mongo = mongoose.connection.readyState === 1 ? 'ok' : 'down';

  try {
    await connection.ping();
    checks.redis = 'ok';
  } catch {
    checks.redis = 'down';
  }

  const allOk = Object.values(checks).every((v) => v === 'ok');
  res.status(allOk ? 200 : 503).json({ success: allOk, data: { checks } });
});

app.use('/api/auth', authRoutes);
app.use('/api/github', githubAuthRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/projects/:projectId/commits', commitRoutes);
app.use('/api/projects/:projectId/memories', memoryRoutes);
app.use('/api/projects/:projectId/chats', chatRoutes);
app.use('/api/projects/:projectId/timeline', timelineRoutes);
app.use('/api/projects/:projectId/dependency-graph', dependencyRoutes);
app.use('/api/projects/:projectId/documentation', documentationRoutes);
app.use('/api/projects/:projectId/search', searchRoutes);
app.use('/api/webhooks', webhookRoutes);

app.use((req, res) => {
  res.status(404).json({ success: false, error: { message: 'Route not found.' } });
});

app.use(errorHandler);

module.exports = app;
