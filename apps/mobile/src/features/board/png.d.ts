// Metro turns an imported picture into a module id that Image accepts.
declare module "*.png" {
  const asset: number;
  export default asset;
}
