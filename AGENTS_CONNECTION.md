# Axon MCP — Agent Connection Guide (Graphify-First Architecture)

Connect coding agents (Claude Code, Antigravity, OpenCode, Codex, Cursor) and
other agents (Grokbot, OpenBot) to the Axon handoff-hub MCP server so they can
share context, memories, and tasks across sessions and tools.

## MCP Endpoint

| Setting | Value |
|---------|-------|
| URL | `https://handoff-mcp.vercel.app/mcp` |
| Transport | Streamable HTTP (stateless) |
| Auth | `Authorization: Bearer <YOUR_TOKEN>` |
| Token source | Create at https://handoff.aimar.cc (Setup & devices) |

## Storage Architecture: Graphify Knowledge Graph (PRIMARY)

All memory data is stored as Graphify graph nodes — individual JSON files under
`~/.graphify-out/`. This replaces the old centralized Supabase/local-JSON state
document. Each memory, decision, blocker, task, event, claim, approval, and
integration is a separate graph node. Agents traverse edges instead of scanning
full text documents — dramatically less token consumption.

Graphify (Apache-2.0) is local-first: no network calls during graph analysis,
no code execution from source files, no credential storage.

## 1. Claude Code

Add to `~/.claude.json`:

```json
{
  "mcpServers": {
    "axon": {
      "type": "http",
      "url": "https://handoff-mcp.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TOKEN>"
      }
    }
  }
}
```

Then restart Claude Code and run `/mcp` to verify.

## 2. Antigravity (Google)

Add to `~/.gemini/config/mcp_config.json`:

```json
{
  "mcpServers": {
    "axon": {
      "url": "https://handoff-mcp.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TOKEN>"
      }
    }
  }
}
```

## 3. OpenCode

Add to `~/.opencode/mcp.json`:

```json
{
  "mcpServers": {
    "axon": {
      "url": "https://handoff-mcp.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TOKEN>"
      }
    }
  }
}
```

## 4. Codex (CLI & VS Code)

Add to `~/.codex/config.toml`:

```toml
[mcp_servers.axon]
url = "https://handoff-mcp.vercel.app/mcp"
http_headers = { Authorization = "Bearer <YOUR_TOKEN>" }
```

## 5. Cursor

Add to `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "axon": {
      "url": "https://handoff-mcp.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TOKEN>"
      }
    }
  }
}
```

## 6. VS Code Copilot

Add to `~/.config/Code/User/mcp.json` or `.vscode/mcp.json`:

```json
{
  "servers": {
    "axon": {
      "type": "http",
      "url": "https://handoff-mcp.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TOKEN>"
      }
    }
  }
}
```

## 7. Grokbot

Add to your Grokbot MCP config:

```json
{
  "mcpServers": {
    "axon": {
      "url": "https://handoff-mcp.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TOKEN>"
      }
    }
  }
}
```

## 8. OpenBot

OpenBot agents connect via the OpenBot MCP tool registry:

```json
{
  "mcpServers": {
    "axon": {
      "url": "https://handoff-mcp.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TOKEN>"
      }
    }
  }
}
```

Then use `openbot.test_mcp_server` to verify the connection.

## Graphify MCP — Knowledge Graph Memory (Optional, for graph queries)

```json
{
  "mcpServers": {
    "graphify": {
      "command": "graphify-mcp",
      "args": ["--transport", "stdio", "--graph", "/path/to/graphify-out/graph.json"]
    }
  }
}
```

## Tools Available on Axon MCP (61 total)

### Graphify Memory — PRIMARY (25 tools)

| Tool | Purpose |
|------|---------|
| `g_remember` | Save memory as graph node (replaces `remember`) |
| `g_recall` | Recall memory via token-overlap (replaces `recall`) |
| `g_add_decision` | Record architectural decision as graph node |
| `g_list_decisions` | List project decisions |
| `g_add_blocker` | Add blocker as graph node |
| `g_list_blockers` | List open blockers |
| `g_resolve_blocker` | Close a blocker |
| `g_create_task` | Hand work to another agent as graph edge (replaces `hand_off_task`) |
| `g_list_tasks` | List tasks handed to you (replaces `get_my_handoffs`) |
| `g_complete_task` | Mark task done (replaces `complete_handoff`) |
| `g_record_event` | Log completed action (replaces `record_event`) |
| `g_list_events` | Read recent activity (replaces `recent_events`) |
| `g_get_project_state` | Read full project state (replaces `get_project_state`) |
| `g_update_project_state` | Update project status |
| `g_claim_resource` | Advisory lock on resource |
| `g_list_claims` | List active claims |
| `g_release_claim` | Release a claim |
| `g_request_approval` | Request approval |
| `g_list_approvals` | List approvals |
| `g_decide_approval` | Approve/deny approval |
| `g_set_integration` | Register integration |
| `g_list_integrations` | List integrations |
| `g_sync_context` | Compact handoff packet (fast path) |
| `g_migrate` | Convert old Supabase state to Graphify nodes |
| `g_health` | Graphify backend health check |

### OAuth / App Connections (unchanged)

`list_oauth_clients`, `revoke_oauth_sessions`, `canva_connect`, `canva_list_designs`,
`canva_get_design`, `canva_create_design`, `github_get_file`, `github_commit_file`,
`github_commit_files`, `vercel_get_deployment`, `vercel_trigger_redeploy`,
`link_portal_account`, `connected_apps`, `app_list_tools`, `app_call_tool`

### Feature / Router Tools

`whats_new`, `get_archive`, `export_project`, `verify_url`, `allowlist_list`,
`allowlist_update`, `handoff_brief`, `set_agent_profile`, `route_task`,
`plan_task`, `agent_stats`, `create_project`, `move_project`

### File Tools

`request_file_upload`, `confirm_file_upload`, `put_file`, `read_file`,
`list_files`, `get_file`, `delete_file`

## Token-Saving Tips

1. Use `g_sync_context` instead of `g_get_project_state` — returns `{changed:false}` in a few tokens when nothing changed.
2. Use `g_remember` / `g_recall` — graph edge traversal costs far fewer tokens than full-text scanning.
3. Pass `verbose:false` (default) to `g_recall` — returns compact 300-char summaries.
4. Use `handoff_brief` at session start/end instead of reading full state.

## Security Notes

- Tokens are per-device; create separate tokens for each agent/tool.
- Revoke tokens immediately if a device is compromised.
- Never put secrets in memory content — memory is shared across connected agents.
- GitHub and Vercel tools are owner-only (`HUB_OWNER_USER_IDS`).
- State files are stored at `~/.graphify-out/` with `0700` directory and `0600` file permissions (owner-only).
- OAuth/user data remains in Supabase; memory data is in Graphify graph nodes.

## Migration from Old State

If you have existing data in the old Supabase/local-JSON state, call `g_migrate`
once per user to convert all memories, decisions, blockers, tasks, events,
claims, approvals, and integrations into Graphify graph nodes.