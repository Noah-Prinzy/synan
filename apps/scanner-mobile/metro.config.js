const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);

// Watch workspace packages (@synan/contracts, @synan/scanner-core) and resolve pnpm symlinks.
config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];
config.resolver.unstable_enablePackageExports = true;
config.resolver.unstable_enableSymlinks = true;

// Workspace packages (@synan/contracts, @synan/scanner-core) use ESM `.js` extensions in TypeScript
// relative imports (e.g. `import "../brand.js"` for `brand.ts`). Fall back to stripping `.js` when
// Metro cannot find a literal `.js` file.
const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = (name) =>
    defaultResolveRequest
      ? defaultResolveRequest(context, name, platform)
      : context.resolveRequest(context, name, platform);
  try {
    return resolve(moduleName);
  } catch (err) {
    if ((moduleName.startsWith("./") || moduleName.startsWith("../")) && moduleName.endsWith(".js")) {
      return resolve(moduleName.slice(0, -3));
    }
    throw err;
  }
};

module.exports = config;
