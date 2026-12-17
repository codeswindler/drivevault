import express, { type Express, type RequestHandler } from "express";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { loadSession } from "./lib/auth";
import { errorHandler } from "./lib/http";
import { metricsEndpoint, observeRequests } from "./lib/telemetry";

const app: Express = express();

// Which proxies may set X-Forwarded-For (so req.ip is the real client for audit trails and
// rate limits). Default: only a proxy on this machine. Behind the portal's nginx in
// Kubernetes set TRUST_PROXY="loopback,uniquelocal" (private cluster addresses).
app.set("trust proxy", (process.env["TRUST_PROXY"] ?? "loopback").split(",").map((s) => s.trim()).filter(Boolean));
app.disable("x-powered-by");

app.use(observeRequests);
app.get("/api/metrics", metricsEndpoint);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return { id: req.id, method: req.method, url: req.url?.split("?")[0] };
      },
      res(res) {
        return { statusCode: res.statusCode };
      },
    },
  }),
);

const securityHeaders: RequestHandler = (_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Cache-Control", "no-store");
  next();
};

/**
 * CSRF defence: the session cookie is SameSite=Lax (not sent on cross-site
 * POSTs) and any request body must be JSON, which a cross-site form cannot
 * produce without a CORS preflight (and no CORS is enabled).
 */
const requireJsonForWrites: RequestHandler = (req, res, next) => {
  const hasBody = Number(req.headers["content-length"] ?? 0) > 0 || !!req.headers["transfer-encoding"];
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) && hasBody) {
    if (!req.is("application/json")) {
      res.status(415).json({ error: "Requests must be sent as JSON" });
      return;
    }
  }
  next();
};

// Document uploads carry base64 files (up to 5 MB); every other request stays small.
const smallJson = express.json({ limit: "100kb" });
const uploadJson = express.json({ limit: "8mb" });
const jsonBody: RequestHandler = (req, res, next) =>
  (req.method === "POST" && /^\/(me|customers\/\d+)\/documents\/?$/.test(req.path) ? uploadJson : smallJson)(req, res, next);

app.use("/api", securityHeaders, cookieParser(), jsonBody, requireJsonForWrites, loadSession, router);
app.use(errorHandler);

export default app;
