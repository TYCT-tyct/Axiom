// The part of jsdom the structure comparison uses; the package ships no types and the checks need only this much.
declare module "jsdom" {
  export class JSDOM {
    constructor(html?: string);
    window: Window & typeof globalThis;
  }
}
