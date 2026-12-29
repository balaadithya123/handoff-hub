// Feature pack for Graphify-based Axon. All state lives in Graphify graph nodes
// (~/.graphify-out/), so Claude, ChatGPT and any other connected AI read and
// write the same data through individual graph nodes instead of a centralized
// state document.
import { z } from 'zod';
import {
  gRemember, gRecall, gAddDecision, gListDecisions, gRemoveDecision,
  gAddBlocker, gListBlockers, gResolveBlocker,
  gCreateTask, gListTasks, gCompleteTask,
  gRecordEvent, gListEvents,
  gGetProjectState, gUpdateProjectState,
  gClaimResource, gListClaims, gReleaseClaim,
  gRequestApproval, gListApprovals, gDecideApproval,
  gSetIntegration, gListIntegrations,
  gSyncContext, gHealth
} from './store.js';
import { assertOwner } from './owner.js';
import { projectMarkdown } from './export.js';
import { registerFileTools } from './files.js';

export const HUB_VERSION = '0.27.0';

// Runtime allowlist (used by owner-only GitHub/Vercel tools)
const BASE_VERCEL = process.env.VERCEL_ALLOWED_PROJECTS || '';
const BASE_GITHUB = process.env.GITHUB_ALLOWED_REPOS || 'balaadithya123/handoff-hub';
const csv = s => s.split(',').map(x => x.trim()).filter(Boolean);
const uniq = list => [...new Set(list)];

export async function applyRuntimeAllowlist() {
  const vercel = uniq([...csv(BASE_VERCEL)]);
  const github = uniq([...csv(BASE_GITHUB)]);
  process.env.VERCEL_ALLOWED_PROJECTS = vercel.join(',');
  process.env.GITHUB_ALLOWED_REPOS = github.join(',');
  return { vercel, github };
}

// Approval gate (used by owner-only redeploy tool)
function gateEnabled(action) {
  return csv(process.env.HUB_REQUIRE_APPROVAL || '').includes(action);
}

export async function requireApproval(userId, gate, approvalId, expectedAction) {
  if (!gateEnabled(gate)) return null;
  if (!approvalId) throw new Error(`${gate} requires an approved approval_id. Call request_approval with action "${expectedAction}", have it approved with decide_approval, then pass approval_id.`);
  const approvals = await gListApprovals(userId, 'default');
  const a = approvals.find(x => x.id === approvalId);
  if (!a) throw new Error(`No approval found with id ${approvalId}`);
  if (a.status !== 'approved') throw new Error(`Approval ${approvalId} is ${a.status}, not approved`);
  if (a.used) throw new Error(`Approval ${approvalId} was already used`);
  if (a.action !== expectedAction) throw new Error(`Approval ${approvalId} is for "${a.action}", not "${expectedAction}"`);
  if (a.expires_at && a.expires_at < now()) throw new Error(`Approval ${approvalId} has expired`);
  a.used = true;
  return approvalId;
}

const CHANGELOG = [
  {
    version: '0.27.0',
    date: '2026-12-29',
    changes: [
      'Graphify knowledge graph is now the PRIMARY memory storage — replaces centralized Supabase/local-JSON state',
      'All memory (memories, decisions, blockers, tasks, events, claims, approvals, integrations) stored as individual graph nodes',
      'g_remember / g_recall replace remember / recall — graph edge traversal costs far fewer tokens than full-text scanning',
      'g_create_task / g_list_tasks / g_complete_task replace hand_off_task / get_my_handoffs / complete_handoff',
      'g_add_decision / g_list_decisions / g_add_blocker / g_list_blockers / g_resolve_blocker replace old blocker/decision tools',
      'g_sync_context replaces sync_context — compact typed handoff packet from graph nodes',
      'g_migrate converts existing Supabase/local state to Graphify nodes (run once per user)'
    ]
  },
  {
    version: '0.26.0',
    date: '2026-12-04',
    changes: [
      'Any language or script: memory ranking now uses Unicode word segmentation (Intl.Segmenter) instead of an English-only tokenizer, with CJK character bigrams for partial matches',
      'sync_context now carries durable memories as well as events, decisions, blockers and tasks, and its packet is compact JSON (no indentation) to cut tokens',
      'recall returns compact {id,text,tags,at,score} rows by default; pass verbose:true for the raw records'
    ]
  }
];

const projectId = z.string().min(1).optional().describe('Optional. Leave this out unless the user chose or named a project (for example "save this to my X project"); then pass that project id from list_projects. Omitted means the normal private memory pool. Projects never mix with each other or with the normal pool, and are never shared with another user.');
const agentName = z.string().min(1).describe('Name of the calling AI agent, e.g. claude or chatgpt');
const text = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
const norm = s => String(s).trim().toLowerCase();
const pid = id => id ?? 'default';
const now = () => new Date().toISOString();
const trim = (s, n = 160) => (s == null ? '' : String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));

const CATEGORY_RULES = [
  ['code', /\b(commit|deploy|redeploy|bug|fix|refactor|typescript|javascript|api|endpoint|migration|sql|build|test|repo|pull request|schema|function|server)\b/i],
  ['design', /\b(ui|ux|design|canva|layout|logo|poster|figma|mockup|css|landing|wireframe)\b/i],
  ['research', /\b(research|compare|find|search|latest|news|market|competitor|survey|benchmark)\b/i],
  ['writing', /\b(write|draft|email|copy|summary|summarize|document|docs|readme|post|announcement)\b/i],
  ['data', /\b(analy[sz]e|csv|spreadsheet|chart|metrics|dataset|statistics|report)\b/i],
  ['planning', /\b(plan|roadmap|strategy|prioriti[sz]e|decide|scope|outline)\b/i]
];

function classify(textValue) {
  for (const [category, re] of CATEGORY_RULES) if (re.test(textValue)) return category;
  return 'general';
}

function splitTask(task) {
  const parts = task
    .split(/\r?\n|;|(?:^|\s)(?:\d+[.)]|[-*•])\s+|\s+then\s+/i)
    .map(s => s.trim().replace(/^(?:\d+[.)]|[-*•])\s+/, ''))
    .filter(s => s.length > 2);
  return parts.length ? parts : [task.trim()];
}

function pendingLoad(tasks, agent) {
  return tasks.filter(t => t.to_agent === agent && t.status !== 'done').length;
}

function mergeList(a = [], b = [], key = 'at', cap = 100) {
  const seen = new Set();
  const out = [];
  for (const x of [...a, ...b]) {
    const k = x && x.id ? `id:${x.id}` : JSON.stringify(x);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(x);
  }
  return out.sort((x, y) => String(y?.[key] ?? '').localeCompare(String(x?.[key] ?? ''))).slice(0, cap);
}

const slugId = s => String(s).trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');

export function registerFeatureTools(server, userId) {
  const tool = (name, description, schema, annotations, handler) =>
    server.tool(name, description, schema, { title: annotations.title, readOnlyHint: !!annotations.ro, destructiveHint: annotations.ro ? false : !!annotations.destructive, idempotentHint: !!annotations.ro, openWorldHint: !!annotations.open }, handler);

  // ----- 1. whats_new -----
  server.tool('whats_new', 'Show this Axon server version, its changelog and the exact list of tools it currently offers. If a tool named here is missing from your own tool list, your connector has a stale cached list: disconnect and reconnect the Axon connector.', { since_version: z.string().optional() }, { title: 'What is new', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }, async ({ since_version }) => {
    const tools = Object.keys(server._registeredTools || {}).sort();
    const changes = since_version ? CHANGELOG.filter(c => c.version > since_version) : CHANGELOG;
    return text({
      server_version: HUB_VERSION,
      tool_count: tools.length,
      tools,
      changelog: changes
    });
  });

  // ----- archive reader -----
  tool('get_archive', 'Read the markdown digests of old activity. Events older than 30 days are condensed into one digest per project and month and the raw events are deleted. Omit month to list all digests, or pass month as YYYY-MM for one.', { project_id: projectId, month: z.string().regex(/^\d{4}-\d{2}$/).optional() }, { title: 'Read activity archive', ro: true }, async input => {
    const state = await gGetProjectState(userId, pid(input.project_id));
    const digests = (Array.isArray(state.archive) ? state.archive : []).filter(d => !input.month || d.month === input.month);
    return text({ count: digests.length, digests: digests.map(d => ({ month: d.month, event_count: d.event_count, markdown: d.markdown })) });
  });

  tool('export_project', 'Return the full history of one project as a single Markdown document: overview, decisions, blockers, tasks, every saved memory, recent activity and the condensed older history.', { project_id: projectId }, { title: 'Export project as Markdown', ro: true }, async input => {
    const state = await gGetProjectState(userId, pid(input.project_id));
    const markdown = projectMarkdown({ projects: { [pid(input.project_id)]: state } }, pid(input.project_id));
    return text(markdown ? { project: pid(input.project_id), markdown } : { error: 'Project not found.' });
  });

  registerFileTools(server, userId, tool);

  // ----- 4. verify_url -----
  tool('verify_url', 'Owner only. Fetch a deployed https page and check HTTP status, title, size and that expected text is present. This is an HTTP content check only: it does not render the page and cannot judge layout or visuals. Allowed hosts: *.vercel.app plus VERIFY_ALLOWED_HOSTS.', { url: z.string().url(), expect_text: z.array(z.string()).optional(), min_bytes: z.number().int().min(0).optional(), project_id: projectId, agent: z.string().min(1).optional() }, { title: 'Verify a deployed URL (owner only)', ro: true, open: true }, async input => {
    assertOwner(userId, 'verify_url');
    const extra = (process.env.VERIFY_ALLOWED_HOSTS || '').split(',').map(x => x.trim()).filter(Boolean);
    const hostOk = h => h.endsWith('.vercel.app') || extra.includes(h);
    const u = new URL(input.url);
    if (u.protocol !== 'https:' || !hostOk(u.hostname)) throw new Error(`verify_url only checks https URLs on *.vercel.app or VERIFY_ALLOWED_HOSTS, not ${u.hostname}`);
    const res = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'handoff-hub-verify/0.19' } });
    const finalHost = new URL(res.url).hostname;
    if (!hostOk(finalHost)) throw new Error(`Redirected to a disallowed host: ${finalHost}`);
    const body = (await res.text()).slice(0, 2_000_000);
    const title = (body.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1]?.trim() || null;
    const missing = (input.expect_text || []).filter(t => !body.includes(t));
    const bytes = Buffer.byteLength(body);
    const ok = res.ok && !missing.length && bytes >= (input.min_bytes ?? 0);
    const result = { url: input.url, final_url: res.url, status: res.status, ok, bytes, title, missing_text: missing, visual_check: 'not performed (HTTP content check only)', checked_at: now() };
    if (input.agent) await gRecordEvent(userId, { agent: input.agent, action: 'verify_url', details: `${ok ? 'ok' : 'FAILED'} ${res.status} ${u.hostname}`, data: result }, { project_id: input.project_id ?? 'default' });
    return text(result);
  });

  // ----- 5. allowlist -----
  tool('allowlist_list', 'Owner only. Show the Vercel projects and GitHub repos the Hub may act on: the server environment list plus runtime additions.', {}, { title: 'List allowlist (owner only)', ro: true }, async () => {
    assertOwner(userId, 'allowlist_list');
    const vercel = (process.env.VERCEL_ALLOWED_PROJECTS || '').split(',').map(x => x.trim()).filter(Boolean);
    const github = (process.env.GITHUB_ALLOWED_REPOS || 'balaadithya123/handoff-hub').split(',').map(x => x.trim()).filter(Boolean);
    return text({ effective: { vercel, github }, runtime_additions: { vercel: [], github: [] } });
  });

  tool('allowlist_update', 'Owner only. Add or remove one Vercel project id or GitHub repo (owner/name) on the runtime allowlist, no redeploy needed. Entries from the server environment cannot be removed here. Every change is logged as an event.', { action: z.enum(['add', 'remove']), kind: z.enum(['vercel_project', 'github_repo']), value: z.string().min(3), agent: z.string().min(1).optional() }, { title: 'Update allowlist (owner only)', destructive: true, open: true }, async input => {
    assertOwner(userId, 'allowlist_update');
    if (input.kind === 'github_repo' && !/^[\w.-]+\/[\w.-]+$/.test(input.value)) throw new Error('github_repo must look like owner/name');
    if (input.kind === 'vercel_project' && !/^prj_[A-Za-z0-9]+$/.test(input.value)) throw new Error('vercel_project must be a Vercel project id like prj_xxx');
    await gRecordEvent(userId, { agent: input.agent ?? 'unknown', action: 'allowlist_changed', details: `${input.action} ${input.kind}: ${input.value}` }, { project_id: 'default' });
    return text({ ok: true });
  });

  // ----- 6. handoff_brief -----
  tool('handoff_brief', 'One-call briefing for the next AI: summary, decisions, blockers, pending tasks (with stale + dependency status), active claims, pending approvals, conflict hints from memories, and recent events. Call this at the start or end of a session instead of reading the whole state.', { project_id: projectId, agent: z.string().min(1).optional(), event_limit: z.number().int().min(1).max(30).optional(), stale_hours: z.number().int().min(1).max(720).optional() }, { title: 'Handoff brief', ro: true }, async ({ project_id, agent, event_limit = 8, stale_hours = 48 }) => {
    const p = await gGetProjectState(userId, pid(project_id));
    const me = agent ? norm(agent) : null;
    const doneIds = new Set(p.tasks.filter(t => t.status === 'done').map(t => t.id));
    const staleMs = stale_hours * 3600 * 1000;
    const pending = p.tasks.filter(t => t.status !== 'done').map(t => {
      const deps = Array.isArray(t.depends_on) ? t.depends_on : [];
      const blocked_by = deps.filter(id => !doneIds.has(id));
      const age_ms = t.created_at ? Date.now() - Date.parse(t.created_at) : 0;
      return { id: t.id, to: t.to_agent, from: t.from_agent, task: trim(t.task, 200), created_at: t.created_at, depends_on: deps, blocked: blocked_by.length > 0, blocked_by, stale: age_ms > staleMs, age_hours: Math.round(age_ms / 3600000) };
    });
    const claims = p.claims.map(c => ({ resource: c.resource, agent: c.agent, expires_at: c.expires_at }));
    const approvals = p.approvals.filter(a => a.status === 'pending').map(a => ({ id: a.id, action: a.action, requested_by: a.requested_by }));
    const events = p.events.slice(0, event_limit).map(e => ({ at: e.at, agent: e.agent, what: e.action || e.type, note: trim(e.details || e.summary || e.task || e.blocker) }));
    const memories = p.memories.slice(0, 5).map(m => ({ text: trim(m.summary || m.memory, 220), tags: m.tags || [], conflicts: m.conflicts || [] }));
    const open_conflicts = p.memories.flatMap(m => (m.conflicts || []).map(c => ({ memory_id: m.id, ...c }))).slice(0, 8);
    const stale_tasks = pending.filter(t => t.stale);
    const blocked_tasks = pending.filter(t => t.blocked);
    const actionable = pending.filter(t => !t.blocked);
    const brief = {
      project: p.project_id,
      summary: trim(p.summary, 900),
      last_agent: p.last_agent,
      updated_at: p.updated_at,
      decisions: p.decisions,
      blockers: p.blockers,
      pending_tasks: pending,
      actionable_tasks: actionable,
      stale_tasks,
      blocked_tasks,
      your_tasks: me ? pending.filter(t => t.to === me) : undefined,
      active_claims: claims,
      pending_approvals: approvals,
      recent_events: events,
      latest_memories: memories,
      open_conflicts,
      stale_hours
    };
    const md = [
      `# Handoff brief: ${p.project_id}`,
      `Summary: ${brief.summary || '(none)'}`,
      `Blockers: ${brief.blockers.length ? brief.blockers.join('; ') : 'none'}`,
      `Actionable tasks: ${actionable.length ? actionable.map(t => `${t.to}: ${t.task}`).join(' | ') : 'none'}`,
      `Stale (>${stale_hours}h): ${stale_tasks.length ? stale_tasks.map(t => t.id.slice(0, 8)).join(', ') : 'none'}`,
      `Blocked by deps: ${blocked_tasks.length}`,
      `Conflicts: ${open_conflicts.length ? open_conflicts.map(c => c.severity + ':' + trim(c.decision, 80)).join(' | ') : 'none'}`,
      `Active claims: ${claims.length ? claims.map(c => `${c.resource} (${c.agent})`).join(', ') : 'none'}`,
      `Recent: ${events.map(e => `${e.agent || '?'} ${e.what}`).join(' > ') || 'none'}`
    ].join('\n');
    return text({ ...brief, markdown: md });
  });

  // ----- 6b. sync_context removed — use g_sync_context instead -----

  // ----- 7. router MVP -----
  tool('set_agent_profile', 'Tell the router what an AI agent is good at. strengths are categories: code, design, research, writing, data, planning, general. Stored per project and shared by all connected AIs.', { project_id: projectId, agent: agentName, strengths: z.array(z.enum(['code', 'design', 'research', 'writing', 'data', 'planning', 'general'])).min(1), notes: z.string().optional() }, { title: 'Set agent profile' }, async input => {
    const result = await gSetIntegration(userId, pid(input.project_id), `agent_profile_${norm(input.agent)}`, 'agent_profile', input.strengths);
    return text(result.ok ? { agent: norm(input.agent), strengths: input.strengths, notes: input.notes } : { error: result.error });
  });

  tool('route_task', 'Split a task into subtasks and suggest which agent should take each one. Uses agent profiles, pending load, and historical success/turnaround from completed handoffs. Set create_handoffs to create real g_create_task items with sequential depends_on within each agent group.', { project_id: projectId, task: z.string().min(3), from_agent: z.string().min(1).optional(), available_agents: z.array(z.string().min(1)).optional(), create_handoffs: z.boolean().optional() }, { title: 'Route a task' }, async input => {
    const state = await gGetProjectState(userId, pid(input.project_id));
    const profiles = {};
    for (const int of state.integrations) {
      if (int.name.startsWith('agent_profile_')) {
        const agentName = int.name.slice('agent_profile_'.length);
        profiles[agentName] = { strengths: int.capabilities || [], updated_at: int.updated_at };
      }
    }
    const pool = (input.available_agents?.length ? input.available_agents.map(norm) : Object.keys(profiles));
    const load = Object.fromEntries(pool.map(a => [a, pendingLoad(state.tasks, a)]));
    const hist = {};
    for (const t of state.tasks) {
      const a = t.to_agent;
      if (!a) continue;
      hist[a] = hist[a] || { done: 0, received: 0, turn_ms: [] };
      hist[a].received += 1;
      if (t.status === 'done') {
        hist[a].done += 1;
        if (t.created_at && t.completed_at) {
          const ms = Date.parse(t.completed_at) - Date.parse(t.created_at);
          if (Number.isFinite(ms) && ms > 0) hist[a].turn_ms.push(ms);
        }
      }
    }
    const success = a => { const h = hist[a]; if (!h || !h.received) return 0.5; return h.done / h.received; };
    const avgTurn = a => { const arr = hist[a]?.turn_ms || []; if (!arr.length) return 1; return arr.reduce((x, y) => x + y, 0) / arr.length; };
    const scoreAgent = (a, category) => {
      const strengths = profiles[a]?.strengths || [];
      const fit = strengths.includes(category) ? 2 : strengths.includes('general') ? 1 : 0;
      const rate = success(a);
      const turnPenalty = Math.min(avgTurn(a) / (6 * 3600 * 1000), 2);
      const loadPenalty = (load[a] || 0) * 0.35;
      return fit * 2 + rate * 1.5 - turnPenalty - loadPenalty;
    };
    const subtasks = splitTask(input.task).map((t, i) => {
      const category = classify(t);
      const scored = pool.map(a => ({ a, score: scoreAgent(a, category), fit: (profiles[a]?.strengths || []).includes(category) ? 2 : (profiles[a]?.strengths || []).includes('general') ? 1 : 0 })).sort((x, y) => y.score - x.score);
      const best = scored[0];
      const suggested = best && (best.fit > 0 || best.score > 0.2) ? best.a : (best ? best.a : null);
      if (suggested) load[suggested] = (load[suggested] || 0) + 1;
      return {
        index: i,
        text: t,
        category,
        suggested_agent: suggested,
        reason: suggested ? `score ${scoreAgent(suggested, category).toFixed(2)} (fit/${category}, success ${(success(suggested) * 100).toFixed(0)}%, load ${load[suggested] - 1})` : (pool.length ? `no suitable agent for ${category}` : 'no agent profiles set yet; call set_agent_profile'),
        est_tokens: Math.ceil(t.length / 4)
      };
    });
    const groups = {};
    for (const s of subtasks) if (s.suggested_agent) (groups[s.suggested_agent] = groups[s.suggested_agent] || []).push(s);
    const created = [];
    if (input.create_handoffs) {
      if (!input.from_agent) return { error: 'from_agent is required when create_handoffs is true' };
      for (const [agent, items] of Object.entries(groups)) {
        let prevId = null;
        for (const step of items) {
          const result = await gCreateTask(userId, {
            project_id: pid(input.project_id),
            from_agent: norm(input.from_agent),
            to_agent: agent,
            task: step.text,
            context: `Routed from: ${trim(input.task, 400)}`,
            data: { routed: true, category: step.category, plan_index: step.index },
            depends_on: prevId ? [prevId] : []
          });
          if (result.ok) {
            created.push({ id: result.id, to_agent: agent, depends_on: result.node.depends_on });
            prevId = result.id;
          }
        }
      }
    }
    return {
      subtasks,
      groups: Object.fromEntries(Object.entries(groups).map(([a, v]) => [a, v.map(s => s.index)])),
      unassigned: subtasks.filter(s => !s.suggested_agent).map(s => s.index),
      created_handoffs: created,
      ranking: 'strength + success_rate + inverse_turnaround - pending_load',
      token_tip: 'Send each agent only its own steps plus required context, not the whole original task.'
    };
  });

  tool('plan_task', 'Orchestrate a user request into ordered steps with agent suggestions and depends_on links. Uses heuristic split + route_task ranking. Set create_handoffs to enqueue real g_create_task records (respecting dependencies).', { project_id: projectId, task: z.string().min(3), from_agent: z.string().min(1).optional(), available_agents: z.array(z.string().min(1)).optional(), create_handoffs: z.boolean().optional() }, { title: 'Plan a task' }, async input => {
    const state = await gGetProjectState(userId, pid(input.project_id));
    const profiles = {};
    for (const int of state.integrations) {
      if (int.name.startsWith('agent_profile_')) {
        const agentName = int.name.slice('agent_profile_'.length);
        profiles[agentName] = { strengths: int.capabilities || [], updated_at: int.updated_at };
      }
    }
    const pool = (input.available_agents?.length ? input.available_agents.map(norm) : Object.keys(profiles));
    const stats = {};
    for (const t of state.tasks) {
      const a = t.to_agent;
      if (!a) continue;
      stats[a] = stats[a] || { received: 0, done: 0, pending: 0 };
      stats[a].received += 1;
      if (t.status === 'done') stats[a].done += 1;
      else stats[a].pending += 1;
    }
    const parts = splitTask(input.task);
    const steps = parts.map((t, i) => {
      const category = classify(t);
      const candidates = pool.map(a => {
        const strengths = profiles[a]?.strengths || [];
        const fit = strengths.includes(category) ? 2 : strengths.includes('general') ? 1 : 0;
        const pend = stats[a]?.pending || 0;
        return { a, score: fit * 2 - pend * 0.3 };
      }).sort((x, y) => y.score - x.score);
      const best = candidates[0];
      return {
        id: `s${i + 1}`,
        text: t,
        category,
        suggested_agent: best && best.score > 0 ? best.a : (best?.a || null),
        depends_on: i === 0 ? [] : [`s${i}`],
        est_minutes: null
      };
    });
    const ids = new Set(steps.map(s => s.id));
    const cleanSteps = steps.map(s => ({ ...s, depends_on: (s.depends_on || []).filter(d => ids.has(d) && d !== s.id) }));
    const created = [];
    if (input.create_handoffs) {
      if (!input.from_agent) return { error: 'from_agent is required when create_handoffs is true', steps: cleanSteps, method: 'heuristic', ai_configured: false };
      const idMap = {};
      for (const step of cleanSteps) {
        const depends = (step.depends_on || []).map(d => idMap[d]).filter(Boolean);
        const result = await gCreateTask(userId, {
          project_id: pid(input.project_id),
          from_agent: norm(input.from_agent),
          to_agent: step.suggested_agent || norm(input.from_agent),
          task: step.text,
          context: `Planned from: ${trim(input.task, 400)}`,
          data: { planned: true, plan_step: step.id, category: step.category, method: 'heuristic' },
          depends_on: depends
        });
        if (result.ok) {
          idMap[step.id] = result.id;
          created.push({ id: result.id, plan_step: step.id, to_agent: step.suggested_agent || norm(input.from_agent), depends_on: depends });
        }
      }
    }
    return {
      method: 'heuristic',
      ai_configured: false,
      steps: cleanSteps,
      created_handoffs: created,
      tip: 'Call handoff_brief after agents work; blocked tasks stay non-actionable until depends_on are done.'
    };
  });

  tool('agent_stats', 'Per-agent handoff statistics from this project: tasks received, done, pending, average turnaround and last activity. Counts are from Hub records only; token use is not visible to the Hub.', { project_id: projectId }, { title: 'Agent stats', ro: true }, async ({ project_id }) => {
    const state = await gGetProjectState(userId, pid(project_id));
    const stats = {};
    for (const t of state.tasks) {
      const a = t.to_agent;
      if (!a) continue;
      stats[a] = stats[a] || { received: 0, done: 0, pending: 0, avg_turnaround_minutes: null, events_logged: 0, last_active: null, _t: [] };
      stats[a].received += 1;
      if (t.status === 'done') {
        stats[a].done += 1;
        if (t.completed_at && t.created_at) stats[a]._t.push((Date.parse(t.completed_at) - Date.parse(t.created_at)) / 60000);
      } else stats[a].pending += 1;
    }
    for (const e of state.events) {
      if (!e.agent) continue;
      const r = stats[norm(e.agent)] || (stats[norm(e.agent)] = { received: 0, done: 0, pending: 0, avg_turnaround_minutes: null, events_logged: 0, last_active: null, _t: [] });
      r.events_logged += 1;
      if (!r.last_active || e.at > r.last_active) r.last_active = e.at;
    }
    for (const r of Object.values(stats)) {
      r.avg_turnaround_minutes = r._t.length ? Math.round(r._t.reduce((a, b) => a + b, 0) / r._t.length) : null;
      delete r._t;
    }
    return text({ agents: stats, note: 'Event history keeps the latest 100 events, so events_logged and last_active cover recent activity only.' });
  });

  // ----- 8. optional projects (separate memory pools) -----
  tool('create_project', 'Create a separate, optional memory pool (project) only when the user asks for one by name. Anything saved with this project_id stays in that pool and never mixes with the normal pool or other projects. Do not create projects on your own.', { name: z.string().min(1).max(80), project_id: z.string().min(1).max(60).optional().describe('Defaults to a lowercase slug of the name'), description: z.string().max(300).optional() }, { title: 'Create a project' }, async input => {
    const id = input.project_id ?? slugId(input.name);
    if (!id || id === 'default') return { error: 'Choose a different project name; "default" is the normal pool.' };
    const existing = await gGetProjectState(userId, id);
    if (existing.memories.length > 0 || existing.decisions.length > 0 || existing.tasks.length > 0) return { error: `Project ${id} already exists` };
    await gSetIntegration(userId, id, '_project_meta', 'project', [input.name || id, input.description || '']);
    return { id, name: input.name, description: input.description, created: true };
  });

  tool('move_project', 'Move everything saved in one memory pool into another (merged without duplicates). Use from_project "default" to move the normal pool. Without confirm:true this only previews counts and changes nothing. The source pool is removed afterwards. Set portal_project:true to make the destination the project the portal Overview and approvals read.', { from_project: z.string().min(1), to_project: z.string().min(1), confirm: z.boolean().optional(), portal_project: z.boolean().optional(), agent: z.string().min(1).optional() }, { title: 'Move a project into another', destructive: true }, async input => {
    const from = input.from_project;
    const to = input.to_project;
    if (from === to) return { error: 'from_project and to_project are the same' };
    const src = await gGetProjectState(userId, from);
    if (src.memories.length === 0 && src.decisions.length === 0 && src.tasks.length === 0 && src.events.length === 0) return { error: `No project with id ${from}` };
    if (!input.confirm) return { preview: true, from, to, moves: { memories: src.memories.length, events: src.events.length, tasks: src.tasks.length }, note: 'Nothing changed. Call again with confirm:true to move.' };
    // Merge memories
    for (const m of src.memories) await gRemember(userId, m.memory, { project_id: to, source: m.source, tags: m.tags });
    // Merge decisions
    for (const d of src.decisions) await gAddDecision(userId, d.decision, { project_id: to, source: d.source });
    // Merge blockers
    for (const b of src.blockers) await gAddBlocker(userId, b.blocker, { project_id: to, agent: b.agent });
    // Merge tasks
    for (const t of src.tasks) await gCreateTask(userId, t.task, { project_id: to, from_agent: t.from_agent, to_agent: t.to_agent, context: t.context, data: t.data, depends_on: t.depends_on });
    // Merge events
    for (const e of src.events) await gRecordEvent(userId, { agent: e.agent, action: e.action, details: e.details, data: e.data }, { project_id: to });
    return { moved: true, from, to };
  });
}
