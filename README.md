# DealDesk MCP Server

> The [Model Context Protocol](https://modelcontextprotocol.io) server for
> DealDesk — the AI-native deal pipeline for enterprise CRE brokerages.

Install this server into Claude Desktop, ChatGPT Desktop, or Cursor, and
your AI assistant gains five CRE-brokerage superpowers: abstract a lease
in 90 seconds, draft a market-standard LOI, read your deal pipeline,
search listing comps, and generate a branded space report — all without
leaving the chat.

**Status: stub.** This repository scaffolds the public surface of the
server. The five tools return structured "not yet implemented" responses
today; end-to-end implementations ship in Phase 1 Week 1 of the
[DealDesk Growth Playbook](https://dealdesk.com/playbook). Star the repo
to get notified.

---

## What you can do with it

| Tool | What it does |
|------|--------------|
| `abstract_lease` | Given a lease PDF URL, returns key terms, rent schedule, options, NNN structure, with page-level citations. The flagship. |
| `draft_loi` | Given deal params (tenant, landlord, address, size, rent), drafts a market-standard letter of intent. |
| `pipeline_status` | Reads the authenticated broker's DealDesk deal pipeline — stage, next actions, flags. |
| `comps_search` | Searches DealDesk's curated listing-comps index by metro, asset class, and size range. |
| `space_report` | Generates a branded property-marketing PDF for a given property ID. |

Every tool is authenticated with your DealDesk API key (BYOK). Free-tier
keys have a monthly quota that lifts with a paid DealDesk plan.

---

## Install

### Prerequisites

- Node.js 18.17 or later.
- A DealDesk account and API key. Generate at
  [dealdesk.com/settings/api](https://dealdesk.com/settings/api).

### Claude Desktop

1. Install the package globally:
   ```bash
   npm install -g @dealdesk/mcp
   ```
2. Open Claude Desktop settings → Developer → Edit Config.
3. Add the DealDesk server:
   ```json
   {
     "mcpServers": {
       "dealdesk": {
         "command": "dealdesk-mcp",
         "env": {
           "DEALDESK_API_KEY": "dd_live_..."
         }
       }
     }
   }
   ```
4. Restart Claude Desktop. The five DealDesk tools appear in the tool
   menu.

### ChatGPT Desktop

1. Install the package:
   ```bash
   npm install -g @dealdesk/mcp
   ```
2. Open ChatGPT Desktop → Settings → Connectors → Add MCP Server.
3. Command: `dealdesk-mcp`. Add the `DEALDESK_API_KEY` env var.
4. Save and reload.

### Cursor

1. Install:
   ```bash
   npm install -g @dealdesk/mcp
   ```
2. Open `~/.cursor/mcp.json` (create if missing):
   ```json
   {
     "mcpServers": {
       "dealdesk": {
         "command": "dealdesk-mcp",
         "env": {
           "DEALDESK_API_KEY": "dd_live_..."
         }
       }
     }
   }
   ```
3. Reload Cursor.

### From source (contributors)

```bash
git clone https://github.com/aframe915/dealdesk-mcp.git
cd dealdesk-mcp
npm install
npm run build
# Point your MCP client's command at the local build:
# "command": "node",
# "args": ["/absolute/path/to/dealdesk-mcp/dist/index.js"]
```

---

## Example prompts

Once installed, try these in Claude or ChatGPT:

> "Abstract this lease: https://example.com/leases/acme-tenant.pdf"

> "Draft an LOI for a 12,000 SF office space at 100 Congress in Austin, 7-year term, $42/SF full-service, TI of $60/SF."

> "What deals do I have in review stage this week?"

> "Find industrial comps in the Inland Empire over 100K SF from the last 90 days."

> "Generate a space report for property ID prop_8f3a."

The assistant will call the right tool automatically. No menu, no form —
just talk.

---

## Why this exists

Commercial real estate brokers already use Claude and ChatGPT for drafting
emails, summarizing leases, and researching tenants. Without an MCP
connection, every interaction ends with "now copy-paste this back into
your CRM." With DealDesk's MCP server, the AI talks directly to the deal
pipeline, the abstractor, and the comps index — the broker never leaves
the chat.

Enterprise brokerages benefit twice. Brokers get daily leverage they
install themselves. Ops leads get a single auditable integration point
with DealDesk's API, with permissions scoped to each broker's DealDesk
role. One install; every broker wins.

Read the full context in the
[DealDesk Growth Playbook](https://dealdesk.com/playbook).

---

## Roadmap

| Milestone | Target | Status |
|-----------|--------|--------|
| Repo stub + README + tool skeletons | Week 0 | **Shipped** |
| `abstract_lease` end-to-end | Week 1 | In progress |
| `draft_loi` end-to-end | Week 1 | Queued |
| `pipeline_status`, `comps_search`, `space_report` | Week 2 | Queued |
| Install video (Claude / ChatGPT / Cursor) | Week 2 | Queued |
| Anthropic MCP registry submission | Week 2 | Queued |
| OpenAI connector directory + Smithery | Week 2 | Queued |
| OAuth 2.1 auth flow (replaces API key) | Week 6 | Planned |
| Remote (HTTP) transport | Week 8 | Planned |

Target: **150+ installs, 40+ activated users within 30 days of the
end-to-end launch.**

---

## Configuration

Environment variables (see `.env.example`):

| Variable | Required | Default | Notes |
|----------|----------|---------|-------|
| `DEALDESK_API_KEY` | Yes | — | Generate at dealdesk.com/settings/api |
| `DEALDESK_API_URL` | No | `https://api.dealdesk.com` | Override for staging |
| `DEALDESK_TIMEOUT_MS` | No | `60000` | Per-request timeout |
| `DEALDESK_DEBUG` | No | `false` | Verbose MCP logging to stderr |

---

## Security

- API keys are read from env only. The server never writes your key to
  disk, logs, or network requests outside `DEALDESK_API_URL`.
- All requests go over TLS 1.3 to `api.dealdesk.com`.
- Tools that read pipeline or deal data require a key with the matching
  broker scope. Ops-lead keys see org-wide data; broker keys see their
  own desk only.
- Report security issues to security@dealdesk.com. Public disclosure:
  see [SECURITY.md](SECURITY.md) (coming Week 2).

---

## Contributing

We welcome PRs that add tools, improve ergonomics, or fix bugs. Please:

1. Open an issue before non-trivial PRs.
2. Run `npm run typecheck` and `npm run lint` before submitting.
3. Keep tools single-purpose. One action per tool, composable prompts
   beat monolithic ones.
4. Add a Vitest case in `tests/` for every new tool.

The first five tools are stable contracts — breaking changes to their
input schemas require a major version bump.

---

## License

MIT. See [LICENSE](LICENSE).

---

## About DealDesk

[DealDesk](https://dealdesk.com) is the AI-native deal pipeline for
enterprise CRE brokerages. Lease abstraction, LOI generation, branded
space reports, co-broker marketplace, listing comps, universal export,
Gmail integration, and a deal pipeline that ties it all together.

- **Website:** [dealdesk.com](https://dealdesk.com)
- **Docs:** [docs.dealdesk.com](https://docs.dealdesk.com) (coming soon)
- **Blog:** [dealdesk.com/news](https://dealdesk.com/news) (coming soon)
- **LinkedIn:** [linkedin.com/company/dealdesk](https://linkedin.com/company/dealdesk)
