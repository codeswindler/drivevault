# 5. AI access through a read-only MCP server

Status: accepted

## Decision
Expose loan data to AI assistants through an MCP server that signs in to the API as a named staff user and only issues GET requests. Four tools, all annotated read-only; phones, emails and national IDs masked; one audit line per call without search terms or results; borrower accounts refused.

## Consequences
The assistant can never move money or change a loan, and it sees only what that staff account may see. Write actions, if ever wanted, would need human confirmation in the API, not a new tool.
