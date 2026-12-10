import type { RequestHandler } from "express";

/** Limit requests for each client IP in a rolling time window. */
export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  maxTrackedClients: number;
}

/** Create a bounded in-memory API limiter with a per-process budget. */
export function createRateLimiter(options: RateLimitOptions): RequestHandler {
  const requestsByClient = new Map<string, number[]>();
  return (request, response, next) => {
    const clientId = request.ip || request.socket.remoteAddress || "unknown";
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const recent = (requestsByClient.get(clientId) ?? []).filter(
      (timestamp) => timestamp > cutoff,
    );
    if (recent.length >= options.maxRequests) {
      const firstRequest = recent[0] ?? now;
      const retryAfterSeconds = Math.ceil(
        (firstRequest + options.windowMs - now) / 1_000,
      );
      const retryAfter = String(Math.max(1, retryAfterSeconds));
      const errorPayload = {
        error: "Too many requests. Try again later.",
      };
      response.setHeader("Retry-After", retryAfter);
      response.status(429).json(errorPayload);
      return;
    }
    recent.push(now);
    requestsByClient.set(clientId, recent);
    evictOldClients(requestsByClient, options.maxTrackedClients, clientId);
    next();
  };
}

function evictOldClients(
  clients: Map<string, number[]>,
  maximumClients: number,
  currentClient: string,
): void {
  if (clients.size <= maximumClients) return;
  const oldestClient = clients.keys().next().value;
  if (oldestClient !== undefined && oldestClient !== currentClient) {
    clients.delete(oldestClient);
  }
}
