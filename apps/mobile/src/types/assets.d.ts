// Metro turns an imported asset into a module id that expo-audio and Image accept.
declare module "*.wav" {
  const asset: number;
  export default asset;
}
