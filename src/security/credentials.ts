/**
 * Section 16: credentials must come from environment variables or an OS
 * credential store, never from command-line arguments (which can leak
 * through shell/process history). This module is the single read path so
 * no writer implementation is tempted to accept a --password flag.
 */
export type WordPressCredentials = {
  siteBaseUrl: string;
  username: string;
  applicationPassword: string;
};

export class MissingCredentialsError extends Error {
  constructor(missing: string[]) {
    super(`Missing required environment variable(s): ${missing.join(", ")}`);
    this.name = "MissingCredentialsError";
  }
}

export function loadWordPressCredentials(env: NodeJS.ProcessEnv = process.env): WordPressCredentials {
  const siteBaseUrl = env.WORD_TO_WP_SITE_BASE_URL;
  const username = env.WORD_TO_WP_USERNAME;
  const applicationPassword = env.WORD_TO_WP_APPLICATION_PASSWORD;

  const missing = [
    !siteBaseUrl && "WORD_TO_WP_SITE_BASE_URL",
    !username && "WORD_TO_WP_USERNAME",
    !applicationPassword && "WORD_TO_WP_APPLICATION_PASSWORD",
  ].filter((v): v is string => Boolean(v));

  if (missing.length > 0) {
    throw new MissingCredentialsError(missing);
  }

  return { siteBaseUrl: siteBaseUrl!, username: username!, applicationPassword: applicationPassword! };
}
