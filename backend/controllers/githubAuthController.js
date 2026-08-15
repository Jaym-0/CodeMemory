const jwt = require('jsonwebtoken');
const github = require('../services/githubService');
const projectService = require('../services/projectService');
const User = require('../models/User');
const { clientUrl, jwt: jwtConfig } = require('../config/env');
const { success } = require('../utils/apiResponse');

// A page *navigation* (window.location = url) cannot carry an Authorization header,
// so we can't rely on requireAuth for /oauth/redirect or /oauth/callback. Instead,
// the *initial* "give me the authorize URL" call is authenticated normally (it's a
// regular fetch/axios call), and we encode the user's id into a short-lived signed
// `state` param that GitHub round-trips back to us on /oauth/callback.
const STATE_EXPIRES_IN = '10m';

function signState(userId) {
  return jwt.sign({ sub: userId, purpose: 'github_oauth_state' }, jwtConfig.accessSecret, {
    expiresIn: STATE_EXPIRES_IN,
  });
}

function verifyState(state) {
  const payload = jwt.verify(state, jwtConfig.accessSecret);
  if (payload.purpose !== 'github_oauth_state') {
    throw new Error('Invalid state token.');
  }
  return payload.sub;
}

/** Called via authenticated axios call. Returns the URL the frontend should navigate to. */
async function getAuthorizeUrl(req, res) {
  const state = signState(req.user.id);
  return success(res, 200, { url: github.getAuthorizeUrl(state) });
}

/** GitHub redirects the user's browser back here with a `code` + our `state`. */
async function handleCallback(req, res) {
  const { code, state } = req.query;

  if (!code || !state) {
    return res.redirect(`${clientUrl}/dashboard?github=error&reason=missing_params`);
  }

  let userId;
  try {
    userId = verifyState(state);
  } catch {
    return res.redirect(`${clientUrl}/dashboard?github=error&reason=invalid_state`);
  }

  try {
    const accessToken = await github.exchangeCodeForToken(code);
    await projectService.saveGithubToken(userId, accessToken);
    return res.redirect(`${clientUrl}/dashboard?github=connected`);
  } catch (err) {
    console.error('[github-oauth]', err);
    return res.redirect(`${clientUrl}/dashboard?github=error`);
  }
}

async function status(req, res, next) {
  try {
    const user = await User.findById(req.user.id).select('+githubAccessToken');
    return success(res, 200, { connected: Boolean(user?.githubAccessToken) });
  } catch (err) {
    return next(err);
  }
}

module.exports = { getAuthorizeUrl, handleCallback, status };
