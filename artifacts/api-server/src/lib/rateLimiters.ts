import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { getAuth } from "@clerk/express";
import type { Request, Response } from "express";

const ONE_MINUTE_MS = 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;

function userKey(req: Request): string {
  const userId = getAuth(req)?.userId;
  return userId ? `user:${userId}` : `ip:${ipKeyGenerator(req.ip ?? "")}`;
}

function make429(windowMs: number, detail: string) {
  return (_req: Request, res: Response) => {
    res.status(429).json({
      error: "Too Many Requests",
      message: detail,
      retryAfterSeconds: Math.ceil(windowMs / 1000),
    });
  };
}

export const ipLimiter = rateLimit({
  windowMs: ONE_MINUTE_MS,
  limit: 1000,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => ipKeyGenerator(req.ip ?? ""),
  handler: make429(ONE_MINUTE_MS, "Too many requests from this IP. Please try again later."),
});

export const authUserLimiter = rateLimit({
  windowMs: ONE_MINUTE_MS,
  limit: 300,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  skip: (req) => !getAuth(req)?.userId,
  keyGenerator: userKey,
  handler: make429(ONE_MINUTE_MS, "Too many requests. Please slow down."),
});

export const aiGlobalLimiter = rateLimit({
  windowMs: ONE_HOUR_MS,
  limit: 50,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => `ai-global:${userKey(req)}`,
  handler: make429(ONE_HOUR_MS, "AI hourly limit reached (50 requests/hour). Try again later."),
});

export const aiScanLimiter = rateLimit({
  windowMs: ONE_HOUR_MS,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => `ai-scan:${userKey(req)}`,
  handler: make429(ONE_HOUR_MS, "Receipt scan limit reached (20 scans/hour). Try again later."),
});

export const aiParseLimiter = rateLimit({
  windowMs: ONE_HOUR_MS,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => `ai-parse:${userKey(req)}`,
  handler: make429(ONE_HOUR_MS, "Plan parse limit reached (10 requests/hour). Try again later."),
});
