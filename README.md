# Axon

Cross-AI context handoff and private project memory.

## Memory carrier (v0.26)

`sync_context` is the fast path between AIs. One call returns the typed state another agent needs: summary, decisions, blockers, pending tasks with `blocked_by`, durable memories, recent events with their JSON `data`, claims and approvals. The packet is deduplicated, compact JSON (no indentation) and capped by `budget_tokens` (default 1200).

Pass the returned `v` as `since_version` on the next call. When nothing was written since then, the packet is just `{"v":N,"changed":false,"p":"default"}` — about ten tokens — so polling is cheap. `sync_context` is read-only and is never auto-logged, so it does not bump the cursor.

Text is UTF-8 end to end. Memory recall uses `Intl.Segmenter`, so Chinese, Japanese, Korean, Arabic, Devanagari, Cyrillic and other scripts are tokenized correctly; CJK words also get character bigrams so a partial query matches a longer word. Recall returns compact `{id,text,tags,at,score}` rows by default; pass `verbose:true` for raw records.

## Current GitHub integration

The deployed GitHub operator supports `balaadithya123/handoff-hub` through the Hub-owned GitHub integration. The repository allowlist is controlled by `GITHUB_ALLOWED_REPOS`; when that production variable is absent, the server defaults to `balaadithya123/handoff-hub` so the core repository remains operable. Set the production variable explicitly to the same repository for a fully explicit deployment configuration.

## Provider OAuth

Provider OAuth is controlled by the Axon backend and is isolated per portal account.
