import type { RewriteProvider, RewriteRequest } from "./rewrite-provider.js";

export class MissingLlmConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MissingLlmConfigError";
  }
}

export type LlmConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature?: number;
};

export function loadLlmConfig(env: NodeJS.ProcessEnv = process.env): LlmConfig {
  const baseUrl = env.WORD_TO_WP_LLM_BASE_URL?.trim();
  const apiKey = env.WORD_TO_WP_LLM_API_KEY?.trim();
  const model = env.WORD_TO_WP_LLM_MODEL?.trim();
  const missing = [
    !baseUrl && "WORD_TO_WP_LLM_BASE_URL",
    !apiKey && "WORD_TO_WP_LLM_API_KEY",
    !model && "WORD_TO_WP_LLM_MODEL",
  ].filter((value): value is string => Boolean(value));
  if (missing.length > 0) {
    throw new MissingLlmConfigError(`Missing required environment variable(s): ${missing.join(", ")}`);
  }

  let parsed: URL;
  try {
    parsed = new URL(baseUrl!);
  } catch {
    throw new MissingLlmConfigError("WORD_TO_WP_LLM_BASE_URL must be an http(s) URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new MissingLlmConfigError("WORD_TO_WP_LLM_BASE_URL must be an http(s) URL.");
  }

  const temperatureText = env.WORD_TO_WP_LLM_TEMPERATURE?.trim();
  let temperature: number | undefined;
  if (temperatureText) {
    temperature = Number(temperatureText);
    if (!Number.isFinite(temperature)) {
      throw new MissingLlmConfigError("WORD_TO_WP_LLM_TEMPERATURE must be a number.");
    }
  }

  return { baseUrl: baseUrl!.replace(/\/+$/, ""), apiKey: apiKey!, model: model!, temperature };
}

function safeBody(text: string, apiKey: string): string {
  return text.replaceAll(apiKey, "[REDACTED]").slice(0, 300);
}

type ChatFlags = { jsonMode: boolean; temperature?: number };

async function postChat(config: LlmConfig, request: RewriteRequest, fetchImpl: typeof fetch, flags: ChatFlags): Promise<string> {
  let response: Response;
  try {
    response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: request.user },
        ],
        ...(flags.temperature !== undefined ? { temperature: flags.temperature } : {}),
        ...(flags.jsonMode ? { response_format: { type: "json_object" } } : {}),
      }),
      signal: AbortSignal.timeout(300_000),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new Error("The model did not respond within 5 minutes.");
    }
    throw error;
  }

  const text = await response.text();
  if (response.status === 400 && flags.temperature !== undefined && /temperature/i.test(text)) {
    return postChat(config, request, fetchImpl, { ...flags, temperature: undefined });
  }
  if (response.status === 400 && flags.jsonMode && /response_format|json/i.test(text)) {
    return postChat(config, request, fetchImpl, { ...flags, jsonMode: false });
  }
  if (!response.ok) {
    throw new Error(`LLM request failed: HTTP ${response.status} ${safeBody(text, config.apiKey)}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new Error("LLM response was not JSON.");
  }
  const content =
    parsed &&
    typeof parsed === "object" &&
    "choices" in parsed &&
    Array.isArray((parsed as { choices: unknown }).choices)
      ? (parsed as { choices: Array<{ message?: { content?: unknown } }> }).choices[0]?.message?.content
      : undefined;
  if (typeof content !== "string" || content.trim().length === 0) {
    throw new Error("LLM response did not include message content.");
  }
  return content;
}

export function createOpenAiCompatibleProvider(config: LlmConfig, fetchImpl: typeof fetch = fetch): RewriteProvider {
  return {
    complete(request: RewriteRequest) {
      return postChat(config, request, fetchImpl, { jsonMode: true, temperature: config.temperature }).then((content) => ({ content }));
    },
  };
}
