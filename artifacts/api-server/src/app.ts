import express, { type Express, type Request, type Response } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import { clerkMiddleware } from "@clerk/express";
import {
  CLERK_PROXY_PATH,
  clerkProxyMiddleware,
} from "./middlewares/clerkProxyMiddleware";
import router from "./routes";
import { attachLocale } from "./lib/locale";
import { logger } from "./lib/logger";
import { ipLimiter } from "./lib/rateLimiters";
import { getMigrationStatus } from "./lib/migrationStatus";

const app: Express = express();

// Replit's deployment proxy sits in front of the app and adds an
// X-Forwarded-For header. Without telling Express to trust it, req.ip
// resolves incorrectly AND express-rate-limit (v7+) throws a synchronous
// ValidationError ("ERR_ERL_UNEXPECTED_X_FORWARDED_FOR") on every request,
// which surfaces as a 500 on every route (including /api/healthz) in
// production. Trusting exactly one hop matches Replit's single reverse proxy.
app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());

app.use(cors({ credentials: true, origin: true }));
app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));

app.use(clerkMiddleware());

app.use(attachLocale);

app.use(ipLimiter);

app.get("/health", (_req: Request, res: Response) => {
  const { state, error } = getMigrationStatus();
  if (state === "ok") {
    res.status(200).json({ status: "ok", migrations: "applied" });
  } else if (state === "failed") {
    res.status(503).json({
      status: "error",
      event: "MIGRATION_FAILED",
      migrations: "failed",
      error,
    });
  } else {
    res.status(503).json({ status: "starting", migrations: "pending" });
  }
});

app.use("/api", router);

export default app;
