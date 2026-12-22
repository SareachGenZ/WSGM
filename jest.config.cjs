// Run all workspace suites with their own transforms and module mappings.
module.exports = {
  projects: ["<rootDir>/apps/*/jest.config.cjs", "<rootDir>/packages/*/jest.config.cjs"],
  maxWorkers: 2,
};
