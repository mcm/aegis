declare module 'oidc-provider' {
  class Provider {
    constructor(issuer: string, config?: any);
    callback(): any;
    interactionDetails(req: any, res: any): Promise<any>;
    interactionFinished(req: any, res: any, result: any, options?: any): Promise<void>;
    Grant: any;
    on(event: string, listener: (...args: any[]) => void): this;
    [key: string]: any;
  }

  export { Provider };
  export default Provider;
}
