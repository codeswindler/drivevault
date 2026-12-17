# DriveVault MCP server

A [Model Context Protocol](https://modelcontextprotocol.io) server that lets an AI assistant
(Claude Desktop, Claude Code, any MCP client) answer questions about the loan book, such as
"which loans are most overdue?" or "how is LN-2026-0089 repaying?", without being able to change anything.

## Design

- **Read-only by construction.** The server's API client has only a `GET` method, and every tool
  is annotated `readOnlyHint: true`. There is no tool that approves, pays, reverses or edits.
- **The API stays the gatekeeper.** The server signs in to the DriveVault API as a named staff
  user and calls the same endpoints the portal uses. The API's session, permission and rate-limit
  checks apply; the server has no database access. Borrower accounts are refused at start-up.
  Use a dedicated, least-privilege staff account.
- **Data minimisation.** Phone numbers, emails and national ID numbers are masked
  (`+254 7** *** 229`, `a***@domain`, `****4115`), including inside activity text. Documents,
  chassis and logbook numbers are never returned. The dashboard's recent-activity feed is dropped.
- **Audit.** Every tool call writes one JSON line to stderr (and to `MCP_AUDIT_LOG` if set):
  time, tool, staff user ID, identifiers such as the loan number, item count and outcome.
  Free-text search terms and results are never logged.

## Tools

| Tool | What it answers |
| --- | --- |
| `portfolio_summary` | Money out, collected, arrears, portfolio at risk, loans by status, work waiting |
| `find_loans` | Search by loan number, borrower or registration; filter by status |
| `get_loan` | One loan: balance, arrears, repayment behaviour, next installments, recent payments |
| `loans_in_arrears` | Overdue loans, worst first |

## Run

Environment variable names (values are yours; never commit them):
`DRIVEVAULT_API_URL` (default `http://localhost:8080/api`), `DRIVEVAULT_MCP_EMAIL`,
`DRIVEVAULT_MCP_PASSWORD`, optional `MCP_AUDIT_LOG`.

Example client configuration (Claude Desktop `claude_desktop_config.json`, or `.mcp.json` for
Claude Code). Keep the real password out of version control:

```json
{
  "mcpServers": {
    "drivevault": {
      "command": "pnpm",
      "args": ["--dir", "/path/to/drivevault/artifacts/mcp-server", "start"],
      "env": {
        "DRIVEVAULT_API_URL": "http://localhost:8080/api",
        "DRIVEVAULT_MCP_EMAIL": "assistant@your-lender.example",
        "DRIVEVAULT_MCP_PASSWORD": "<from your secret store>"
      }
    }
  }
}
```

## Tests

```
pnpm --filter @workspace/mcp-server run test        # masking unit tests
API_URL=http://localhost:8080/api pnpm --filter @workspace/mcp-server run test:e2e
```

The end-to-end test starts the real server over stdio with the official MCP client against a
running API with demo data (development database only) and checks the tool list, masking, input
validation, the audit trail and that a borrower account is refused.
