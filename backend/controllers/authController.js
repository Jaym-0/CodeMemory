const { validationResult } = require('express-validator');
const authService = require('../services/authService');
const { success, failure } = require('../utils/apiResponse');
const { nodeEnv } = require('../config/env');

const REFRESH_COOKIE_NAME = 'cm_refresh_token';

const refreshCookieOptions = {
  httpOnly: true,
  secure: nodeEnv === 'production',
  sameSite: 'lax',
  path: '/api/auth',
  maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
};

function handleValidation(req, res) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    failure(res, 422, 'Validation failed', errors.array());
    return false;
  }
  return true;
}

async function register(req, res, next) {
  if (!handleValidation(req, res)) return;
  try {
    const { name, email, password } = req.body;
    const { accessToken, refreshToken, user } = await authService.registerUser({
      name,
      email,
      password,
    });
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions);
    return success(res, 201, { accessToken, user });
  } catch (err) {
    return next(err);
  }
}

async function login(req, res, next) {
  if (!handleValidation(req, res)) return;
  try {
    const { email, password } = req.body;
    const { accessToken, refreshToken, user } = await authService.loginUser({
      email,
      password,
    });
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions);
    return success(res, 200, { accessToken, user });
  } catch (err) {
    return next(err);
  }
}

async function refresh(req, res, next) {
  try {
    const token = req.cookies[REFRESH_COOKIE_NAME];
    if (!token) return failure(res, 401, 'No refresh token provided.');

    const { accessToken, refreshToken, user } = await authService.refreshSession(token);
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions);
    return success(res, 200, { accessToken, user });
  } catch (err) {
    return next(err);
  }
}

async function logout(req, res) {
  res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/auth' });
  return success(res, 200, { message: 'Logged out.' });
}

async function logoutAll(req, res, next) {
  try {
    await authService.revokeAllSessions(req.user.id);
    res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/auth' });
    return success(res, 200, { message: 'All sessions revoked.' });
  } catch (err) {
    return next(err);
  }
}

async function me(req, res) {
  return success(res, 200, { user: req.user });
}

module.exports = { register, login, refresh, logout, logoutAll, me };
