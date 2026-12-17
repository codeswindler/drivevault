#!/usr/bin/env node
/**
 * DriveVault MCP server (stdio). Gives an AI assistant read-only access to loan data
 * through the DriveVault API, signed in as a staff user.
 *
 * Environment (names only; values never logged):
 *   DRIVEVAULT_API_URL        e.g. http://localhost:8080/api
 *   DRIVEVAULT_MCP_EMAIL      staff account the assistant acts as (least privilege)
 *   DRIVEVAULT_MCP_PASSWORD
 *   MCP_AUDIT_LOG             optional file for the per-call audit trail (always on stderr)
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { DriveVaultApi } from "./api";
import { registerTools } from "./tools";

const baseUrl = process.env["DRIVEVAULT_API_URL"] ?? "http://localhost:8080/api";
const email = process.env["DRIVEVAULT_MCP_EMAIL"];
const password = process.env["DRIVEVAULT_MCP_PASSWORD"];

if (!email || !password) {
  process.stderr.write("Set DRIVEVAULT_MCP_EMAIL and DRIVEVAULT_MCP_PASSWORD (a staff account).\n");
  process.exit(2);
}

const api = new DriveVaultApi(baseUrl, email, password);
try {
  const user = await api.signIn();
  process.stderr.write(JSON.stringify({ event: "mcp_signed_in", staffUserId: user.id, role: user.role }) + "\n");
} catch (err) {
  process.stderr.write(`DriveVault MCP server could not sign in: ${(err as Error).message}\n`);
  process.exit(1);
}

const server = new McpServer(
  { name: "drivevault-loans", version: "0.1.0" },
  { instructions: "Read-only DriveVault loan data. Amounts are whole Kenyan shillings. Contact details are masked. You cannot change loans or payments with these tools." },
);
registerTools(server, api);
await server.connect(new StdioServerTransport());
