import { z } from "zod";

const runtimeEnvironmentSchema = z.strictObject({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
});

/** Validated runtime settings shared by the API and Render start command. */
export const runtimeConfig = runtimeEnvironmentSchema.parse({
  NODE_ENV: process.env.NODE_ENV,
  PORT: process.env.PORT,
});
