const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false, // never returned by default queries
    },
    avatarUrl: {
      type: String,
      default: null,
    },
    githubAccessToken: {
      // encrypted at rest in a later phase (Phase 2: GitHub integration)
      type: String,
      select: false,
      default: null,
    },
    refreshTokenVersion: {
      // bumping this invalidates all existing refresh tokens (logout-all / security)
      type: Number,
      default: 0,
    },
    role: {
      type: String,
      enum: ['user', 'admin'],
      default: 'user',
    },
    settings: {
      theme: { type: String, default: 'dark' },
      emailNotifications: { type: Boolean, default: true },
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

userSchema.index({ email: 1 }, { unique: true });

module.exports = mongoose.model('User', userSchema);
