import { Router, static as serveStatic } from "express";
import { getAbsoluteFSPath } from "swagger-ui-dist";
import spec from "../../../../lib/api-spec/openapi.yaml";

/**
 * API documentation: the OpenAPI 3.1 contract (the same file the typed clients are
 * generated from) and Swagger UI. Served outside production unless API_DOCS_ENABLED=true.
 */
const router = Router();

export const docsEnabled = () => process.env["API_DOCS_ENABLED"] === "true" || (process.env["API_DOCS_ENABLED"] !== "false" && process.env["NODE_ENV"] !== "production");

router.get("/openapi.yaml", (_req, res) => {
  res.type("application/yaml").send(spec);
});

router.use("/docs/assets", serveStatic(getAbsoluteFSPath(), { index: false, maxAge: "1h" }));

router.get(["/docs", "/docs/"], (_req, res) => {
  res.type("html").send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>DriveVault API</title>
<link rel="stylesheet" href="/api/docs/assets/swagger-ui.css"></head>
<body><div id="ui"></div>
<script src="/api/docs/assets/swagger-ui-bundle.js"></script>
<script src="/api/docs/init.js"></script></body></html>`);
});

// Kept as a separate file so the page works with a strict Content-Security-Policy (no inline script).
router.get("/docs/init.js", (_req, res) => {
  res.type("application/javascript").send(`SwaggerUIBundle({ url: "/api/openapi.yaml", dom_id: "#ui", withCredentials: true });`);
});

export default router;
