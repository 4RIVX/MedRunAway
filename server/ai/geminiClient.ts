import { z } from "zod";

const GEMINI_API_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
const MODEL_PAGE_SIZE = 1_000;
const MAX_MODEL_PAGES = 3;
const MAX_RESPONSE_BYTES = 16_384;
const MAX_OUTPUT_TOKENS = 256;

const modelSchema = z.looseObject({
  name: z.string().trim().min(1).max(256),
  supportedGenerationMethods: z.array(z.string().max(64)).max(32).default([]),
});
const modelListResponseSchema = z.looseObject({
  models: z.array(modelSchema).max(MODEL_PAGE_SIZE).default([]),
  nextPageToken: z.string().max(512).optional(),
});
const generateContentResponseSchema = z.looseObject({
  candidates: z
    .array(
      z.looseObject({
        content: z.looseObject({
          parts: z
            .array(z.looseObject({ text: z.string().max(8_192).optional() }))
            .max(16),
        }),
      }),
    )
    .max(8)
    .optional(),
});

const responseJsonSchema = {
  type: "object",
  properties: {
    why: { type: "string" },
    affectedFacilities: { type: "array", items: { type: "string" } },
    suggestedAction: { type: "string" },
    caveats: { type: "array", items: { type: "string" } },
  },
  required: ["why", "affectedFacilities", "suggestedAction", "caveats"],
  additionalProperties: false,
};

/** Model metadata used to verify model availability and generation support. */
export type GeminiModel = z.infer<typeof modelSchema>;

/** Network boundary used by the explainer and deterministic test doubles. */
export interface GeminiTransport {
  listModels(signal: AbortSignal): Promise<GeminiModel[]>;
  generateContent(
    modelId: string,
    prompt: string,
    signal: AbortSignal,
  ): Promise<string>;
}

/** Create a Gemini REST client that keeps the API key in request headers. */
export function createGeminiRestTransport(apiKey: string): GeminiTransport {
  return {
    listModels: (signal) => listAvailableModels(apiKey, signal),
    generateContent: (modelId, prompt, signal) =>
      generateText(apiKey, modelId, prompt, signal),
  };
}

async function listAvailableModels(
  apiKey: string,
  signal: AbortSignal,
): Promise<GeminiModel[]> {
  const models: GeminiModel[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_MODEL_PAGES; page += 1) {
    const query = createModelQuery(pageToken);
    const response = await requestJson(
      `${GEMINI_API_BASE_URL}/models?${query}`,
      apiKey,
      signal,
    );
    const result = modelListResponseSchema.parse(response);
    models.push(...result.models);
    pageToken = result.nextPageToken;
    if (!pageToken) break;
  }
  return models;
}

function createModelQuery(pageToken: string | undefined): string {
  const query = new URLSearchParams({ pageSize: String(MODEL_PAGE_SIZE) });
  if (pageToken) query.set("pageToken", pageToken);
  return query.toString();
}

async function generateText(
  apiKey: string,
  modelId: string,
  prompt: string,
  signal: AbortSignal,
): Promise<string> {
  const url = new URL(
    `/models/${encodeURIComponent(modelId)}:generateContent`,
    GEMINI_API_BASE_URL,
  );
  const response = await fetch(url, {
    method: "POST",
    headers: createHeaders(apiKey),
    body: JSON.stringify(createGenerationRequest(prompt)),
    signal,
  });
  const payload = await parseJsonResponse(response, signal);
  const result = generateContentResponseSchema.parse(payload);
  const generatedText = result.candidates?.[0]?.content.parts
    .map((part) => part.text)
    .find((text): text is string => text !== undefined);
  if (!generatedText) throw new Error("Gemini returned no explanation text.");
  return generatedText;
}

function createGenerationRequest(prompt: string): Record<string, unknown> {
  return {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      responseMimeType: "application/json",
      responseJsonSchema,
    },
  };
}

function createHeaders(apiKey: string): HeadersInit {
  return {
    "Content-Type": "application/json",
    "x-goog-api-key": apiKey,
  };
}

async function requestJson(
  url: string,
  apiKey: string,
  signal: AbortSignal,
): Promise<unknown> {
  const response = await fetch(url, {
    headers: createHeaders(apiKey),
    signal,
  });
  return parseJsonResponse(response, signal);
}

async function parseJsonResponse(
  response: Response,
  signal: AbortSignal,
): Promise<unknown> {
  if (!response.ok) throw new Error("Gemini request failed.");
  const body = await readBoundedBody(response, signal);
  return JSON.parse(body) as unknown;
}

async function readBoundedBody(
  response: Response,
  signal: AbortSignal,
): Promise<string> {
  const body = response.body;
  if (body === null) throw new Error("Gemini response body is unavailable.");
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let streamComplete = false;
  while (!streamComplete) {
    const next = await reader.read();
    if (next.done) {
      streamComplete = true;
      continue;
    }
    totalBytes += next.value.byteLength;
    if (totalBytes > MAX_RESPONSE_BYTES) {
      await reader.cancel(signal.reason);
      throw new Error("Gemini response exceeded the size limit.");
    }
    chunks.push(next.value);
  }
  return decodeChunks(chunks, totalBytes);
}

function decodeChunks(chunks: Uint8Array[], totalBytes: number): string {
  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}
