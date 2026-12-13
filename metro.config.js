const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// react-native-maps has no web implementation. Keep web previews loading.
const mapsStub = path.resolve(__dirname, "src/lib/web/reactNativeMapsStub.tsx");
const resolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === "web" && moduleName === "react-native-maps") return { type: "sourceFile", filePath: mapsStub };
  return (resolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
