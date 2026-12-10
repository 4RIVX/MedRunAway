import { afterEach, describe, expect, it, vi } from "vitest";
import { createGeminiRestTransport } from "../../server/ai/geminiClient.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function parseRequestUrl(input: RequestInfo | URL | undefined): URL {
  if (input instanceof URL) return input;
  if (typeof input === "string") return new URL(input);
  if (input instanceof Request) return new URL(input.url);
  throw new Error("Mock request URL is missing.");
}

function parseRequestBody(body: BodyInit | null | undefined): string {
  if (typeof body !== "string")
    throw new Error("Mock request body is not text.");
  return body;
}

describe("Gemini REST transport", () => {
  it("paginates model metadata and keeps the key out of the URL", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          models: [
            {
              name: "models/gemini-3.8-flash",
              supportedGenerationMethods: ["generateContent"],
            },
          ],
          nextPageToken: "next-page",
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          models: [
            {
              name: "models/another-model",
              supportedGenerationMethods: ["embedContent"],
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const transport = createGeminiRestTransport("test-secret");

    const models = await transport.listModels(new AbortController().signal);
    const firstRequest = fetchMock.mock.calls[0];
    const secondRequest = fetchMock.mock.calls[1];
    if (!firstRequest || !secondRequest) {
      throw new Error("Expected two model-list requests.");
    }

    expect(models.map((model) => model.name)).toEqual([
      "models/gemini-3.8-flash",
      "models/another-model",
    ]);
    expect(parseRequestUrl(firstRequest[0]).searchParams.get("pageSize")).toBe(
      "1000",
    );
    expect(
      parseRequestUrl(secondRequest[0]).searchParams.get("pageToken"),
    ).toBe("next-page");
    expect(parseRequestUrl(firstRequest[0]).href).not.toContain("test-secret");
    expect(new Headers(firstRequest[1]?.headers).get("x-goog-api-key")).toBe(
      "test-secret",
    );
  });

  it("requests JSON and reads model output", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        candidates: [
          {
            content: {
              parts: [{ text: '{"why":"safe"}' }],
            },
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const transport = createGeminiRestTransport("server-only-key");

    const text = await transport.generateContent(
      "gemini-3.8-flash",
      "computed facts only",
      new AbortController().signal,
    );
    const request = fetchMock.mock.calls[0];
    if (!request) throw new Error("Expected one generation request.");
    const body = JSON.parse(parseRequestBody(request[1]?.body)) as {
      generationConfig: { maxOutputTokens: number; responseMimeType: string };
    };

    expect(text).toBe('{"why":"safe"}');
    expect(parseRequestUrl(request[0]).pathname).toContain(
      "/models/gemini-3.8-flash:generateContent",
    );
    expect(request[1]?.method).toBe("POST");
    expect(body.generationConfig).toMatchObject({
      maxOutputTokens: 256,
      responseMimeType: "application/json",
    });
    expect(new Headers(request[1]?.headers).get("x-goog-api-key")).toBe(
      "server-only-key",
    );
  });

  it("bounds responses and hides upstream errors", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(new Uint8Array(16_385)))
      .mockResolvedValueOnce(
        new Response("private upstream detail", { status: 500 }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const transport = createGeminiRestTransport("test-secret");
    const signal = new AbortController().signal;

    await expect(transport.listModels(signal)).rejects.toThrow(
      "Gemini response exceeded the size limit",
    );
    await expect(transport.listModels(signal)).rejects.toThrow(
      "Gemini request failed.",
    );
  });
});
