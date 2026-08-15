module.exports = {
  testEnvironment: 'node',
  setupFiles: ['<rootDir>/tests/setupEnv.js'],
  testTimeout: 20000, // MongoMemoryServer's first boot (downloading/starting mongod) can be slow
};
