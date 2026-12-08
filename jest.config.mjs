// The project is "type": "module", so the test files run as native ES modules.
// No Babel transform is configured; the `test` script sets
// NODE_OPTIONS=--experimental-vm-modules to turn on Jest's native ESM support.
export default {
  testEnvironment: 'node',
  transform: {},
};
