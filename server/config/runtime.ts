import { z } from "zod";

const runtimeEnvironmentSchema = z.strictObject({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  GEMINI_API_KEY: z.string().trim().min(1).max(512).optional(),
  GEMINI_MODEL: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._-]{1,80}$/)
    .default("gemini-3.8-flash"),
  DEMO_MODE: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  AI_DAILY_CALL_LIMIT: z.coerce.number().int().min(1).max(1_000).default(30),
});

/** Validated runtime settings shared by the API and Render start command. */
export const runtimeConfig = runtimeEnvironmentSchema.parse({
  NODE_ENV: process.env.NODE_ENV,
  PORT: process.env.PORT,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  GEMINI_MODEL: process.env.GEMINI_MODEL,
  DEMO_MODE: process.env.DEMO_MODE,
  AI_DAILY_CALL_LIMIT: process.env.AI_DAILY_CALL_LIMIT,
});
