// Learn more: https://docs.expo.dev/guides/customizing-metro/
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// @colyseus/sdk imports the Node package `ws` as a fallback for when there is no global WebSocket.
// React Native has one, but Metro would still try to bundle `ws`, which needs Node's stream, http
// and net modules and fails. Inside the SDK only, `ws` resolves to a shim that is the global
// WebSocket. Remove this once the SDK stops importing `ws` on React Native.
const WS_SHIM = path.resolve(__dirname, "src/net/colyseus/wsShim.ts");
const SDK_DIR = `${path.sep}@colyseus${path.sep}sdk${path.sep}`;
const upstreamResolveRequest = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === "ws" && context.originModulePath.includes(SDK_DIR)) {
    return { type: "sourceFile", filePath: WS_SHIM };
  }
  return (upstreamResolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
