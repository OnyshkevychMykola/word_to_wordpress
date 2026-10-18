import { describe, expect, it } from "vitest";
import { createOpenAiCompatibleProvider, loadLlmConfig, type LlmConfig } from "../../src/ai/openai-compatible.js";

const config: LlmConfig = {
  baseUrl: "https://api.openai.com/v1",
  apiKey: "sk-test",
  model: "gpt-5-mini",
  temperature: 0.4,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("createOpenAiCompatibleProvider", () => {
  it("retries without temperature when the model only allows the default", async () => {
    const bodies: unknown[] = [];
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      bodies.push(body);
      if ("temperature" in body) {
        return jsonResponse(
          {
            error: {
              message: "Unsupported value: 'temperature' does not support 0.4 with this model. Only the default (1) value is supported.",
              param: "temperature",
            },
          },
          400,
        );
      }
      return jsonResponse({ choices: [{ message: { content: "{\"leaves\":[]}" } }] });
    }) as typeof fetch;

    const result = await createOpenAiCompatibleProvider(config, fetchImpl).complete({ system: "rules", user: "{}" });
    expect(result.content).toContain("leaves");
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).not.toHaveProperty("temperature");
    expect(bodies[1]).toMatchObject({ response_format: { type: "json_object" } });
  });

  it("omits temperature when it is not configured", async () => {
    let body: Record<string, unknown> = {};
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return jsonResponse({ choices: [{ message: { content: "{\"ok\":true}" } }] });
    }) as typeof fetch;

    const { temperature: _temperature, ...withoutTemperature } = config;
    await createOpenAiCompatibleProvider(withoutTemperature, fetchImpl).complete({ system: "rules", user: "{}" });
    expect(body).not.toHaveProperty("temperature");
  });

  it("reads a blank temperature as unset", () => {
    const loaded = loadLlmConfig({
      WORD_TO_WP_LLM_BASE_URL: "https://api.openai.com/v1",
      WORD_TO_WP_LLM_API_KEY: "sk-test",
      WORD_TO_WP_LLM_MODEL: "gpt-5-mini",
      WORD_TO_WP_LLM_TEMPERATURE: "  ",
    });
    expect(loaded.temperature).toBeUndefined();
  });
});
