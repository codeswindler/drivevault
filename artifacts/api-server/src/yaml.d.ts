declare module "*.yaml" {
  const text: string;
  export default text;
}

declare module "swagger-ui-dist" {
  export function getAbsoluteFSPath(): string;
}
