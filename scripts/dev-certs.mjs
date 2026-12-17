#!/usr/bin/env node
// Creates a throwaway certificate authority and a server certificate for the local
// RabbitMQ TLS listener, in ops/rabbitmq/certs (gitignored). Development only:
// the private keys never leave this machine and are never committed.
//   node scripts/dev-certs.mjs           create if missing
//   node scripts/dev-certs.mjs --force   recreate
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "ops", "rabbitmq", "certs");
const force = process.argv.includes("--force");

if (existsSync(join(dir, "server.pem")) && !force) {
  console.log("dev certificates already exist in ops/rabbitmq/certs (use --force to recreate)");
  process.exit(0);
}
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });

// Prefer a local openssl; otherwise run it inside the RabbitMQ image, which ships one.
// Resolve tools to absolute paths once, so a writable directory later on PATH cannot swap them.
function findTool(name) {
  const exts = process.platform === "win32" ? [".exe", ".cmd", ""] : [""];
  for (const d of (process.env.PATH ?? "").split(delimiter)) {
    if (!isAbsolute(d)) continue;
    for (const ext of exts) {
      const candidate = join(d, name + ext);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

const openssl = findTool("openssl");
const docker = findTool("docker");
let run;
try {
  if (!openssl) throw new Error("no openssl");
  execFileSync(openssl, ["version"], { stdio: "ignore" });
  run = (args) => execFileSync(openssl, args, { cwd: dir, stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
} catch {
  if (!docker) throw new Error("Neither openssl nor docker was found on PATH");
  run = (args) => execFileSync(docker, ["run", "--rm", "-v", `${dir}:/certs`, "-w", "/certs", "rabbitmq:4-management", "openssl", ...args], { stdio: ["ignore", "ignore", "pipe"] });
}

writeFileSync(join(dir, "server.ext"), [
  "basicConstraints=CA:FALSE",
  "keyUsage=digitalSignature,keyEncipherment",
  "extendedKeyUsage=serverAuth",
  "subjectAltName=DNS:localhost,DNS:rabbitmq,DNS:logbook-loans-rabbitmq,IP:127.0.0.1",
].join("\n"));

run(["req", "-x509", "-newkey", "rsa:3072", "-nodes", "-days", "825", "-subj", "/CN=DriveVault local dev CA", "-keyout", "ca.key", "-out", "ca.pem"]);
run(["req", "-newkey", "rsa:3072", "-nodes", "-subj", "/CN=localhost", "-keyout", "server.key", "-out", "server.csr"]);
run(["x509", "-req", "-in", "server.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-days", "825", "-sha256", "-extfile", "server.ext", "-out", "server.pem"]);
rmSync(join(dir, "server.csr"));
// The RabbitMQ container runs as an unprivileged user and must be able to read the key.
for (const f of ["server.key", "server.pem", "ca.pem"]) chmodSync(join(dir, f), 0o644);
console.log("created ops/rabbitmq/certs: ca.pem (trust this), server.pem, server.key");
