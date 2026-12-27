const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);
// The API server lives in this repo but is never part of the app bundle.
config.resolver.blockList = [/[/\\]server[/\\](node_modules|src|dist|tests|\.data|uploads)[/\\].*/];

module.exports = withNativeWind(config, { input: './src/theme/global.css', inlineRem: 16 });
