export type RewriteRequest = {
  system: string;
  user: string;
};

export type RewriteResponse = {
  content: string;
};

export interface RewriteProvider {
  complete(request: RewriteRequest): Promise<RewriteResponse>;
}
