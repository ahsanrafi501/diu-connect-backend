# DIU Connect MCP

The backend exposes the MCP SDK's stateless Streamable HTTP transport at `/mcp`. Each HTTP request gets a separate server and transport. API and MCP calls invoke the same profile, project and opportunity services. No model provider API key is required to host these tools.

## Account linking

Set `MCP_PUBLIC_URL` to the public backend origin, for example `https://api.example.edu`. The value is the backend origin, not the frontend origin or `/mcp` path. Production requires HTTPS. Configure the reverse proxy to preserve the correct Host header; the MCP transport validates it. `APP_ORIGIN` remains the trusted Next.js frontend origin.

OAuth discovery, registration, authorization, token exchange and revocation are provided through the installed MCP SDK. Public clients use Authorization Code with S256 PKCE. The authorization resource must match `${MCP_PUBLIC_URL}/mcp` exactly. Redirects require HTTPS except loopback callbacks in development. Client registration does not automatically grant account access.

The member approves the requested scopes on a backend-hosted consent page. A verified DIU account may sign in directly on that page, so linking does not depend on the unfinished frontend. Consent forms have an HttpOnly nonce cookie and verify the request Origin. The selected account, client, redirect, audience and scopes bind the code. Codes expire after two minutes and are single-use.

Supported scopes:

- `profiles:read`: read the connected member's own profile.
- `network:search`: discover currently permitted member, project and opportunity records.
- `profiles:write`: prepare an own-profile change and commit an approved proposal.

Access tokens are opaque and expire after fifteen minutes. Refresh tokens rotate and expire after one day. A consent grant has a seven-day lifetime. Redis stores token digests, short-lived protocol state and grant information; PostgreSQL retains an opaque link reference and revocation metadata. Every tool call checks the current link and account. Website cookies alone never authorize `/mcp` calls. Revoking a link invalidates all tokens for that grant; website logout and MCP link revocation are separate actions.

## Tools

| Tool | Input | Effect |
|---|---|---|
| `get_my_profile` | none | read own profile |
| `search_network` | kind: members/projects/opportunities; query; page; limit | permission-filtered search |
| `prepare_my_profile_change` | patch containing allowed profile fields | returns previewId, exact proposed patch and browser approval URL; makes no profile write |
| `commit_my_profile_change` | previewId | saves only an approved, current, owner/grant-bound proposal |

A proposed write expires after ten minutes. The member opens the approval URL in their signed-in browser, reviews the exact patch and approves or cancels it. Another account cannot approve the proposal. Approval is recorded atomically; it does not itself write the profile. ChatGPT then invokes commit. Commit consumes the proposal once and revalidates the access token, current account and expected profile version. An intervening edit returns a conflict instead of silently overwriting it. An expired, cancelled, unapproved, foreign or revoked proposal performs no profile write.

This browser approval step gives the member a concrete review independent of a model-generated confirmation flag. Never describe a prepared or merely approved proposal as saved.

## Connecting a client

Use the public HTTPS `/mcp` URL in a client supporting remote MCP and OAuth. The client should discover metadata, register, open the authorization URL, obtain consent, exchange the code with its PKCE verifier and request the returned scopes. ChatGPT availability and connection UI depend on the member's account and current product capabilities. This repository's protocol tests verify OAuth and tool behavior; no real ChatGPT account has been linked as part of automated testing.

Network search is unavailable before affiliation approval, including through MCP. Own-profile onboarding is allowed for an active email-verified account. Publishing, applications, connection requests and messages remain website/API workflows. Agentic RAG and autonomous outreach are outside this implementation.
