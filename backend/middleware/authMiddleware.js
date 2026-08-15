const { verifyAccessToken } = require('../utils/tokenUtils');
const User = require('../models/User');
const { failure } = require('../utils/apiResponse');

async function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return failure(res, 401, 'Missing or malformed Authorization header.');
  }

  const token = header.split(' ')[1];

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (err) {
    const message =
      err.name === 'TokenExpiredError' ? 'Access token expired.' : 'Invalid access token.';
    return failure(res, 401, message);
  }

  const user = await User.findById(payload.sub);
  if (!user) {
    return failure(res, 401, 'User no longer exists.');
  }

  req.user = {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    settings: user.settings,
  };
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return failure(res, 403, 'Insufficient permissions.');
    }
    next();
  };
}

module.exports = { requireAuth, requireRole };
