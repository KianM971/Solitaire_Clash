/**
 * Stands in for the Node package `ws` inside @colyseus/sdk on React Native (see metro.config.js).
 * The SDK uses `globalThis.WebSocket` first and only falls back to this, so this is the same thing.
 */
export default globalThis.WebSocket;
