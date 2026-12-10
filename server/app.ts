import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { extname, resolve } from "node:path";
import express, { type ErrorRequestHandler } from "express";
import helmet from "helmet";
import { runtimeConfig } from "./config/runtime.js";
import { createApiRouter } from "./routes/api.js";

const BODY_LIMIT = "16kb";
const BUILD_STATIC_DIRECTORY = resolve(process.cwd(), "dist/public");
const STATIC_DIRECTORY = existsSync(BUILD_STATIC_DIRECTORY)
  ? BUILD_STATIC_DIRECTORY
  : resolve(process.cwd(), "public");
const WELL_KNOWN_DIRECTORY = resolve(process.cwd(), "public", ".well-known");
const SPA_INDEX_PATH = existsSync(resolve(BUILD_STATIC_DIRECTORY, "index.html"))
  ? resolve(BUILD_STATIC_DIRECTORY, "index.html")
  : resolve(process.cwd(), "index.html");
const CSP_DIRECTIVES = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'"],
  styleSrc: ["'self'"],
  imgSrc: ["'self'", "data:", "blob:"],
  connectSrc: ["'self'"],
  fontSrc: ["'self'"],
  frameAncestors: ["'none'"],
  objectSrc: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"],
};

/** Construct the Express application without starting a listening socket. */
export function createApp(): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: { directives: CSP_DIRECTIVES },
      frameguard: { action: "deny" },
    }),
  );
  app.use((_request, response, next) => {
    response.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=()",
    );
    next();
  });
  app.use((request, response, next) => {
    const requestId = randomUUID();
    response.setHeader("X-Request-ID", requestId);
    response.on("finish", () => {
      console.info(
        JSON.stringify({
          requestId,
          method: request.method,
          statusCode: response.statusCode,
        }),
      );
    });
    next();
  });
  app.use(express.json({ limit: BODY_LIMIT, strict: true }));
  app.use("/api", createApiRouter());
  app.use(
    "/.well-known",
    express.static(WELL_KNOWN_DIRECTORY, {
      dotfiles: "ignore",
      index: false,
      maxAge: 0,
      immutable: false,
    }),
  );
  app.use(
    express.static(STATIC_DIRECTORY, {
      dotfiles: "ignore",
      index: false,
      maxAge: runtimeConfig.NODE_ENV === "production" ? "1y" : 0,
      immutable: runtimeConfig.NODE_ENV === "production",
    }),
  );
  app.use((request, response, next) => {
    if (request.path.split("/").some((segment) => segment.startsWith("."))) {
      response.status(404).json({ error: "Not found." });
      return;
    }
    if (
      request.method !== "GET" ||
      request.path === "/api" ||
      request.path.startsWith("/api/") ||
      extname(request.path)
    ) {
      next();
      return;
    }
    response.sendFile(SPA_INDEX_PATH, (error) => {
      if (error && !response.headersSent) next(error);
    });
  });
  app.use((_request, response) =>
    response.status(404).json({ error: "Not found." }),
  );
  app.use(createErrorHandler());
  return app;
}

function createErrorHandler(): ErrorRequestHandler {
  return (error: unknown, _request, response, next) => {
    if (response.headersSent) {
      next(error);
      return;
    }
    const statusCode = getErrorStatus(error);
    const requestId = response.getHeader("X-Request-ID");
    console.error(
      JSON.stringify({ requestId, statusCode, error: getErrorCode(error) }),
    );
    response.status(statusCode).json({
      error:
        statusCode === 413
          ? "Request is too large."
          : "Request could not be processed.",
    });
  };
}

function getErrorStatus(error: unknown): number {
  if (typeof error !== "object" || error === null) return 500;
  const status =
    "statusCode" in error
      ? error.statusCode
      : "status" in error
        ? error.status
        : null;
  return typeof status === "number" && status >= 400 && status < 500
    ? status
    : 500;
}

function getErrorCode(error: unknown): string {
  if (typeof error !== "object" || error === null || !("type" in error))
    return "internal_error";
  return typeof error.type === "string"
    ? error.type.slice(0, 64)
    : "internal_error";
}
