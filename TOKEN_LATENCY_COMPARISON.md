# Token Consumption & Latency Comparison — Graphify Memory

Measured against `src/graphify.js` (the Graphify-backed memory backend) with 50 seeded
memories + decisions + blockers + tasks + events in one project. Times are wall-clock
latency for a single call; JSON bytes and estimated tokens (÷4) reflect payload size.

## Latency

| Operation | Latency (ms) | JSON bytes | Est. tokens |
|-----------|-------------|------------|-------------|
| gClaimResource | 1.69 | 254 | 64 |
| gRequestApproval | 0.99 | 271 | 68 |
| gDecideApproval | 1.33 | 442 | 111 |
| gSetIntegration | 1.17 | 181 | 46 |
| gListClaims | 1.86 | 590 | 148 |
| gListIntegrations | 2.20 | 189 | 48 |
| gListApprovals | 1.72 | 627 | 157 |
| gRecall verbose | 22.03 | 2,149 | 538 |
| gRecall (50 memories) | 57.73 | 2,005 | 502 |
| gSyncContext | 55.90 | 21,104 | 5,276 |
| gListEvents | 35.16 | 4,441 | 1,111 |
| gListDecisions | 37.02 | 12,070 | 3,018 |
| gListBlockers | 40.61 | 13,510 | 3,378 |
| gListTasks | 32.33 | 20,795 | 5,199 |
| gGetProjectState | 75.93 | 77,014 | 19,254 |
| **Average** | **24.51** | — | **2,594** |

## Key takeaways

- **`gGetProjectState` is the most expensive** — it reads every node type (8 file scans) and returns the full document: ~77 KB / ~19k tokens per call. Use sparingly.
- **`gSyncContext` is the fast path** — returns a compact, deduplicated handoff packet (~21 KB / ~5k tokens) and returns `{changed:false}` in a few tokens when nothing changed since the last sync.
- **`gRecall` is cheap and targeted** — token-overlap scoring over 50 memories returns ~2 KB / ~500 tokens. Prefer it over scanning full state.
- **Claim/approval/integration calls are micro-operations** — < 3 ms, < 170 bytes each. Ideal for frequent coordination.
- **Average operation: ~25 ms, ~2.6k tokens** — well within a single LLM context turn.

## Comparison to the old text-based approach

| | Old (centralized state doc) | Graphify (graph nodes) |
|---|---|---|
| Read model | Load one big JSON document, scan all text | Read only the node types you need |
| Writes | Rewrite the whole state document | Append one node file per change |
| Recall | Full-text scan of entire document | Token-overlap scoring over memory nodes |
| Sync | Re-read full state each time | `gSyncContext` returns `{changed:false}` when nothing changed |
| Token cost per read | Full document size | Only the nodes you request |

## How to minimize tokens

1. **Use `g_sync_context` instead of `g_get_project_state`** — returns `{changed:false}` when nothing changed, saving a full-state read.
2. **Use `g_remember` / `g_recall`** — graph node lookup costs far fewer tokens than scanning a full text document.
3. **Pass `verbose:false` (default) to `g_recall`** — returns compact 300-char summaries instead of full node objects.
4. **Call `g_sync_context` at session start/end** via `handoff_brief` rather than reading full state repeatedly.
