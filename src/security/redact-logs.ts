const REDACTED_HEADER_NAMES = new Set(["authorization", "cookie", "x-wp-nonce", "set-cookie"]);

/** Section 16: redact Authorization, Cookie, X-WP-Nonce, and Set-Cookie headers from logs. */
export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    out[key] = REDACTED_HEADER_NAMES.has(key.toLowerCase()) ? "[REDACTED]" : value;
  }
  return out;
}

/** Deep-redacts any object property whose key looks like a secret, for structured logging. */
export function redactForLogging<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => redactForLogging(item)) as unknown as T;
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entryValue] of Object.entries(value as Record<string, unknown>)) {
      out[key] = REDACTED_HEADER_NAMES.has(key.toLowerCase()) || /password|secret|token|nonce/i.test(key) ? "[REDACTED]" : redactForLogging(entryValue);
    }
    return out as T;
  }
  return value;
}
