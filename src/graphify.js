/**
 * Graphify knowledge-graph storage — PRIMARY memory backend for Axon.
 *
 * Replaces the conventional centralized state document (Supabase/local JSON)
 * with deterministic graph nodes stored as individual JSON sidecar files.
 * Each memory, decision, blocker, task, event, claim, approval, and project
 * is a separate graph node. Agents traverse edges instead of scanning full
 * text documents — dramatically less token consumption.
 *
 * Graphify (Apache-2.0) security model: local-first, no network calls during
 * graph analysis, no code execution from source files, no shell=True, no
 * credential storage. See Graphify SECURITY.md for the full threat model.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

/* ------------------------------------------------------------------ */
/*  Storage directory resolution                                      */
/* ------------------------------------------------------------------ */

// Serverless hosts such as Vercel run the function from a read-only home
// directory (/home/sbx_userXXXX), so ~/.graphify-out cannot be created there.
// Resolve the first writable directory instead and re-check whenever the
// candidate list changes (e.g. tests that set GRAPHIFY_OUT).
let resolvedDir = null;
let resolvedKey = null;

function candidateDirs() {
  const envDir = String(process.env.GRAPHIFY_OUT || '').trim();
  const dirs = [];
  if (envDir) dirs.push(envDir);
  dirs.push(path.join(os.homedir(), '.graphify-out'));
  dirs.push(path.join(os.tmpdir(), 'graphify-out'));
  return [...new Set(dirs)];
}

async function isWritableDir(dir) {
  try {
    await fs.mkdir(dir, { recursive: true });
    const probe = path.join(dir, `.write-probe-${process.pid}-${Date.now()}`);
    await fs.writeFile(probe, 'ok', { mode: 0o600 });
    await fs.unlink(probe).catch(() => {});
    try { await fs.chmod(dir, 0o700); } catch { /* chmod may not be available */ }
    return true;
  } catch {
    return false;
  }
}

export async function getGraphifyDir() {
  const candidates = candidateDirs();
  const key = candidates.join('|');
  if (resolvedDir && resolvedKey === key) return resolvedDir;
  for (const dir of candidates) {
    if (await isWritableDir(dir)) {
      resolvedDir = dir;
      resolvedKey = key;
      return dir;
    }
  }
  // Nothing was writable: surface one clear error instead of a bare ENOENT
  // from a later write to a directory that does not exist.
  const fallback = candidates[candidates.length - 1];
  await fs.mkdir(fallback, { recursive: true });
  resolvedDir = fallback;
  resolvedKey = key;
  return fallback;
}

async function ensureGraphifyOut() {
  const dir = await getGraphifyDir();
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

async function nodePath(type, id) {
  const dir = await getGraphifyDir();
  return path.join(dir, `axon_${type}_${id}.json`);
}

async function writeFileEnsured(file, content) {
  try {
    await fs.writeFile(file, content, { mode: 0o600 });
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
    // The writable directory may have been wiped between calls (ephemeral
    // /tmp on serverless). Recreate it and retry once.
    const dir = path.dirname(file);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(file, content, { mode: 0o600 });
  }
}

async function writeNode(type, id, data) {
  await ensureGraphifyOut();
  const file = await nodePath(type, id);
  const content = JSON.stringify({ ...data, type, id, at: data.at ?? new Date().toISOString() }, null, 2);
  await writeFileEnsured(file, content);
  return file;
}

async function readNode(type, id) {
  try {
    const raw = await fs.readFile(await nodePath(type, id), 'utf8');
    return JSON.parse(raw);
  } catch { return null; }
}

async function deleteNode(type, id) {
  try { await fs.unlink(await nodePath(type, id)); } catch { /* file may not exist */ }
}

async function listNodes(type) {
  const dir = await ensureGraphifyOut();
  let files = [];
  try { files = await fs.readdir(dir); } catch { return []; }
  const prefix = `axon_${type}_`;
  const suffix = '.json';
  return files
    .filter(f => f.startsWith(prefix) && f.endsWith(suffix))
    .map(f => f.slice(prefix.length, -suffix.length));
}

async function readAllNodes(type) {
  const ids = await listNodes(type);
  const out = [];
  for (const id of ids) {
    const node = await readNode(type, id);
    if (node) out.push(node);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/*  Token helper                                                      */
/* ------------------------------------------------------------------ */

function tokenize(text) {
  const s = String(text || '').normalize('NFKC').toLowerCase();
  const STOP = new Set(('a an the and or but if in on at to for of is are was were be been being it this that these those with from as by not no yes you your we our they their i me my'.split(' ')));
  const out = [];
  const words = s.match(/[\p{L}\p{N}][\p{L}\p{N}_.\/-]*/gu) || [];
  for (const w of words) {
    const t = w.trim();
    if (!t) continue;
    if (t.length < 2 && /^[a-z0-9_.\/-]+$/.test(t)) continue;
    if (STOP.has(t)) continue;
    out.push(t);
  }
  return out;
}

function scoreMatch(queryTokens, content) {
  const cTokens = new Set(tokenize(content));
  let overlap = 0;
  for (const t of queryTokens) if (cTokens.has(t)) overlap += 1;
  return queryTokens.length ? overlap / queryTokens.length : 0;
}

/* ------------------------------------------------------------------ */
/*  MEMORY (primary)                                                  */
/* ------------------------------------------------------------------ */

/**
 * Store a memory as a graph node with tagged edges to projects, decisions,
 * and agents. Replaces the old text-based `remember` tool.
 */
export async function gRemember(userId, memory, opts = {}) {
  const { project_id = 'default', source = 'unknown', tags = [], decisions = [] } = opts;
  const id = `mem_${crypto.randomUUID()}`;
  const node = {
    project_id,
    source,
    tags,
    memory,
    decisions,
    user_id: userId,
    summary: extractSummary(memory),
    enriched: false
  };
  await writeNode('mem', id, node);
  return { ok: true, id, node };
}

/**
 * Recall memories by token-overlap ranking across graph nodes.
 * Returns compact rows instead of full text.
 */
export async function gRecall(userId, query = '', opts = {}) {
  const { project_id = 'default', limit = 10, verbose = false } = opts;
  const nodes = await readAllNodes('mem');
  const filtered = nodes.filter(n => n.project_id === project_id && n.user_id === userId);
  if (!filtered.length) return { ok: true, results: [], method: 'empty', count: 0 };

  const qTokens = tokenize(query);
  const scored = filtered.map(n => ({
    ...n,
    score: qTokens.length ? scoreMatch(qTokens, `${n.memory || ''} ${(n.tags || []).join(' ')} ${(n.decisions || []).join(' ')}`) : 0,
    rank_method: qTokens.length ? 'graph_token_overlap' : 'recency'
  }));
  scored.sort((a, b) => b.score - a.score || String(b.at || '').localeCompare(String(a.at || '')));
  const top = scored.slice(0, limit);

  const results = top.map(n => {
    if (verbose) return n;
    return {
      id: n.id,
      text: Array.from(String(n.summary || n.memory || '').replace(/\s+/g, ' ').trim()).slice(0, 300).join(''),
      tags: Array.isArray(n.tags) && n.tags.length ? n.tags : [],
      at: n.at,
      score: Number((n.score ?? 0).toFixed(3))
    };
  });
  return { ok: true, results, method: qTokens.length ? 'graph_token_overlap' : 'recency', count: results.length };
}

/* ------------------------------------------------------------------ */
/*  DECISIONS                                                         */
/* ------------------------------------------------------------------ */

export async function gAddDecision(userId, decision, opts = {}) {
  const { project_id = 'default', source = 'unknown', tags = [] } = opts;
  const id = `dec_${crypto.randomUUID()}`;
  const node = { project_id, source, tags, decision, user_id: userId, status: 'active' };
  await writeNode('dec', id, node);
  return { ok: true, id, node };
}

export async function gListDecisions(userId, opts = {}) {
  const { project_id = 'default' } = opts;
  const nodes = await readAllNodes('dec');
  return nodes.filter(n => n.project_id === project_id && n.user_id === userId)
    .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
}

export async function gRemoveDecision(userId, id) {
  const node = await readNode('dec', id);
  if (!node || node.user_id !== userId) return { ok: false, error: 'Decision not found' };
  await deleteNode('dec', id);
  return { ok: true, id };
}

/* ------------------------------------------------------------------ */
/*  BLOCKERS                                                          */
/* ------------------------------------------------------------------ */

export async function gAddBlocker(userId, blocker, opts = {}) {
  const { project_id = 'default', agent = 'unknown' } = opts;
  const id = `blk_${crypto.randomUUID()}`;
  const node = { project_id, agent, blocker, user_id: userId, status: 'open', created_at: new Date().toISOString() };
  await writeNode('blk', id, node);
  return { ok: true, id, node };
}

export async function gListBlockers(userId, opts = {}) {
  const { project_id = 'default' } = opts;
  const nodes = await readAllNodes('blk');
  return nodes.filter(n => n.project_id === project_id && n.user_id === userId && n.status === 'open')
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

export async function gResolveBlocker(userId, id) {
  const node = await readNode('blk', id);
  if (!node || node.user_id !== userId) return { ok: false, error: 'Blocker not found' };
  node.status = 'resolved';
  node.resolved_at = new Date().toISOString();
  await writeNode('blk', id, node);
  return { ok: true, id, node };
}

/* ------------------------------------------------------------------ */
/*  TASKS / HANDOFFS                                                  */
/* ------------------------------------------------------------------ */

export async function gCreateTask(userId, task, opts = {}) {
  const { project_id = 'default', from_agent, to_agent, context, data = {}, depends_on = [] } = opts;
  const id = `task_${crypto.randomUUID()}`;
  const node = {
    project_id,
    from_agent: from_agent?.toLowerCase(),
    to_agent: to_agent?.toLowerCase(),
    task,
    context: context || '',
    data,
    depends_on,
    status: 'pending',
    user_id: userId,
    created_at: new Date().toISOString(),
    completed_by: null,
    completed_at: null,
    result: null
  };
  await writeNode('task', id, node);
  return { ok: true, id, node };
}

export async function gListTasks(userId, opts = {}) {
  const { project_id = 'default', agent, include_done = false, include_blocked = false } = opts;
  const nodes = await readAllNodes('task');
  const filtered = nodes.filter(n => n.project_id === project_id && n.user_id === userId);
  const me = agent ? String(agent).toLowerCase() : null;
  const doneIds = new Set(filtered.filter(n => n.status === 'done').map(n => n.id));
  const rows = filtered.map(n => {
    const deps = Array.isArray(n.depends_on) ? n.depends_on : [];
    const blockedBy = deps.filter(id => !doneIds.has(id));
    return { ...n, blocked: blockedBy.length > 0, blocked_by: blockedBy };
  });
  let rows2 = rows.filter(n => n.to_agent === me && (include_done || n.status !== 'done'));
  if (!include_blocked) rows2 = rows2.filter(n => !n.blocked);
  return rows2.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

export async function gCompleteTask(userId, taskId, result, agent) {
  const node = await readNode('task', taskId);
  if (!node || node.user_id !== userId) return { ok: false, error: 'Task not found' };
  node.status = 'done';
  node.result = result;
  node.completed_by = String(agent).toLowerCase();
  node.completed_at = new Date().toISOString();
  await writeNode('task', taskId, node);
  return { ok: true, id: taskId, node };
}

/* ------------------------------------------------------------------ */
/*  EVENTS                                                            */
/* ------------------------------------------------------------------ */

export async function gRecordEvent(userId, event, opts = {}) {
  const { project_id = 'default' } = opts;
  const id = `evt_${crypto.randomUUID()}`;
  const node = { project_id, agent: event.agent, action: event.action, details: event.details, data: event.data || {}, user_id: userId, at: new Date().toISOString() };
  await writeNode('evt', id, node);
  return { ok: true, id, node };
}

export async function gListEvents(userId, opts = {}) {
  const { project_id = 'default', limit = 20 } = opts;
  const nodes = await readAllNodes('evt');
  return nodes.filter(n => n.project_id === project_id && n.user_id === userId)
    .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))
    .slice(0, limit);
}

/* ------------------------------------------------------------------ */
/*  PROJECT STATE                                                     */
/* ------------------------------------------------------------------ */

export async function gGetProjectState(userId, projectId = 'default') {
  const [memories, decisions, blockers, tasks, events, claims, approvals, integrations] = await Promise.all([
    readAllNodes('mem'), readAllNodes('dec'), readAllNodes('blk'), readAllNodes('task'),
    readAllNodes('evt'), readAllNodes('claim'), readAllNodes('appr'), readAllNodes('int')
  ]);
  const projMemories = memories.filter(n => n.project_id === projectId && n.user_id === userId);
  const projDecisions = decisions.filter(n => n.project_id === projectId && n.user_id === userId);
  const projBlockers = blockers.filter(n => n.project_id === projectId && n.user_id === userId && n.status === 'open');
  const projTasks = tasks.filter(n => n.project_id === projectId && n.user_id === userId);
  const projEvents = events.filter(n => n.project_id === projectId && n.user_id === userId);
  const projClaims = claims.filter(n => n.project_id === projectId && n.user_id === userId);
  const projApprovals = approvals.filter(n => n.project_id === projectId && n.user_id === userId);
  const projIntegrations = integrations.filter(n => n.project_id === projectId && n.user_id === userId);

  return {
    project_id: projectId,
    memories: projMemories,
    decisions: projDecisions,
    blockers: projBlockers,
    tasks: projTasks,
    events: projEvents.slice(0, 100),
    claims: projClaims,
    approvals: projApprovals,
    integrations: projIntegrations,
    counts: {
      mem: projMemories.length,
      ev: projEvents.length,
      task: projTasks.length,
      dec: projDecisions.length,
      blk: projBlockers.length
    }
  };
}

export async function gUpdateProjectState(userId, projectId, opts = {}) {
  const { summary, decisions, blockers, agent } = opts;
  const projNode = await readNode('proj', projectId) || { project_id: projectId, user_id: userId };
  if (summary !== undefined) projNode.summary = summary;
  if (agent) projNode.last_agent = String(agent).toLowerCase();
  projNode.updated_at = new Date().toISOString();
  await writeNode('proj', projectId, projNode);

  // Replace decisions if provided
  if (decisions !== undefined) {
    const existing = await gListDecisions(userId, { project_id: projectId });
    for (const d of existing) await deleteNode('dec', d.id);
    for (const dec of decisions) await gAddDecision(userId, dec, { project_id: projectId, source: agent || 'system' });
  }

  // Replace blockers if provided
  if (blockers !== undefined) {
    const existing = await gListBlockers(userId, { project_id: projectId });
    for (const b of existing) await deleteNode('blk', b.id);
    for (const blk of blockers) await gAddBlocker(userId, blk, { project_id: projectId, agent: agent || 'system' });
  }

  return { ok: true, project_id: projectId };
}

/* ------------------------------------------------------------------ */
/*  CLAIMS / APPROVALS                                                */
/* ------------------------------------------------------------------ */

export async function gClaimResource(userId, resource, agent, opts = {}) {
  const { project_id = 'default', note, ttl_minutes = 60 } = opts;
  const id = `claim_${crypto.randomUUID()}`;
  const node = {
    project_id, resource, agent: String(agent).toLowerCase(), note, user_id: userId,
    status: 'active', created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + ttl_minutes * 60000).toISOString()
  };
  await writeNode('claim', id, node);
  return { ok: true, id, node };
}

export async function gListClaims(userId, projectId = 'default') {
  const nodes = await readAllNodes('claim');
  const now = new Date().toISOString();
  return nodes.filter(n => n.project_id === projectId && n.user_id === userId && n.status === 'active' && n.expires_at > now);
}

export async function gReleaseClaim(userId, claimId, agent, force = false) {
  const node = await readNode('claim', claimId);
  if (!node || node.user_id !== userId) return { ok: false, error: 'Claim not found' };
  if (node.agent !== String(agent).toLowerCase() && !force) return { ok: false, error: `Held by ${node.agent}` };
  await deleteNode('claim', claimId);
  return { ok: true, id: claimId };
}

export async function gRequestApproval(userId, action, agent, opts = {}) {
  const { project_id = 'default', details, data = {}, ttl_minutes = 1440 } = opts;
  const id = `appr_${crypto.randomUUID()}`;
  const node = {
    project_id, action, details, data, requested_by: String(agent).toLowerCase(),
    status: 'pending', user_id: userId,
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + ttl_minutes * 60000).toISOString()
  };
  await writeNode('appr', id, node);
  return { ok: true, id, node };
}

export async function gListApprovals(userId, projectId = 'default', status) {
  const nodes = await readAllNodes('appr');
  return nodes.filter(n => n.project_id === projectId && n.user_id === userId && (!status || n.status === status))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

export async function gDecideApproval(userId, approvalId, decision, agent, humanConfirmed = false, reason = '') {
  const node = await readNode('appr', approvalId);
  if (!node || node.user_id !== userId) return { ok: false, error: 'Approval not found' };
  if (node.status !== 'pending') return { ok: false, error: `Already ${node.status}` };
  const me = String(agent).toLowerCase();
  if (me === node.requested_by && !humanConfirmed) return { ok: false, error: 'Requesting AI cannot decide own request' };
  node.status = decision === 'approve' ? 'approved' : 'denied';
  node.decided_by = me;
  node.decided_at = new Date().toISOString();
  node.reason = reason;
  await writeNode('appr', approvalId, node);
  return { ok: true, id: approvalId, node };
}

/* ------------------------------------------------------------------ */
/*  INTEGRATIONS                                                      */
/* ------------------------------------------------------------------ */

export async function gSetIntegration(userId, projectId, name, type, capabilities = []) {
  const id = `int_${projectId}_${name}`;
  const node = { project_id: projectId, name, type, capabilities, user_id: userId, updated_at: new Date().toISOString() };
  await writeNode('int', id, node);
  return { ok: true, id, node };
}

export async function gListIntegrations(userId, projectId = 'default') {
  const nodes = await readAllNodes('int');
  return nodes.filter(n => n.project_id === projectId && n.user_id === userId);
}

/* ------------------------------------------------------------------ */
/*  SYNC CONTEXT (compact handoff packet)                             */
/* ------------------------------------------------------------------ */

export async function gSyncContext(userId, projectId = 'default', opts = {}) {
  const { sinceVersion = null, version = 0, agent = null, budgetTokens = 1200 } = opts;
  const state = await gGetProjectState(userId, projectId);

  // Compute a version from the latest node timestamp so the
  // changed:false shortcut works when nothing was written since last sync.
  const allAt = [
    ...state.memories.map(m => m.at),
    ...state.decisions.map(d => d.at),
    ...state.blockers.map(b => b.created_at),
    ...state.tasks.map(t => t.created_at),
    ...state.events.map(e => e.at),
    ...state.claims.map(c => c.created_at),
    ...state.approvals.map(a => a.created_at),
    ...state.integrations.map(i => i.updated_at)
  ];
  const currentVersion = allAt.length ? Math.max(...allAt.map(a => Date.parse(a || 0))) : 0;
  const effectiveVersion = version || currentVersion;

  if (sinceVersion != null && effectiveVersion > 0 && Number(sinceVersion) === Number(effectiveVersion)) {
    return { v: effectiveVersion, changed: false, p: projectId };
  }

  const me = agent ? String(agent).toLowerCase() : null;
  const doneIds = new Set(state.tasks.filter(t => t.status === 'done').map(t => t.id));

  const decisions = state.decisions.map(d => ({ id: d.id, text: d.decision, at: d.at }));
  const blockers = state.blockers.map(b => ({ id: b.id, text: b.blocker, agent: b.agent, at: b.created_at }));
  const tasks = state.tasks
    .filter(t => t.status !== 'done')
    .map(t => {
      const deps = Array.isArray(t.depends_on) ? t.depends_on : [];
      const blockedBy = deps.filter(id => !doneIds.has(id));
      return { id: t.id, to: t.to_agent, from: t.from_agent, task: t.task, blocked: blockedBy.length > 0, blocked_by: blockedBy, at: t.created_at };
    })
    .sort((a, b) => Number(b.to === me) - Number(a.to === me) || String(b.at || '').localeCompare(String(a.at || '')))
    .slice(0, 20);
  const memories = state.memories.map(m => ({ id: m.id, text: m.summary || m.memory, tags: m.tags || [], at: m.at })).slice(0, 8);
  const events = state.events.map(e => ({ at: e.at, by: e.agent, what: e.action, note: e.details })).slice(0, 12);

  return {
    v: effectiveVersion, changed: true, p: projectId,
    ...(state.summary ? { summary: state.summary } : {}),
    decisions, blockers, tasks, memories, events,
    counts: { mem: state.memories.length, ev: state.events.length, task: state.tasks.length }
  };
}

/* ------------------------------------------------------------------ */
/*  MIGRATION: Convert old Supabase/local state to Graphify nodes     */
/* ------------------------------------------------------------------ */

/**
 * Migrate all data from the old centralized state document (Supabase or local
 * JSON) into Graphify graph nodes. This is called once per user during the
 * transition period.
 *
 * @param {string} userId   Axon user id
 * @param {Object} oldState The old state document from store.js getState()
 * @returns {Promise<{ok, migrated: {memories, decisions, blockers, tasks, events, claims, approvals, projects}}>}
 */
export async function migrateFromOldState(userId, oldState) {
  const counts = { memories: 0, decisions: 0, blockers: 0, tasks: 0, events: 0, claims: 0, approvals: 0, projects: 0 };

  const projects = oldState?.projects || {};
  for (const [projectId, p] of Object.entries(projects)) {
    // Migrate project node
    const projNode = {
      project_id: projectId,
      user_id: userId,
      name: p.name,
      description: p.description,
      summary: p.summary,
      last_agent: p.last_agent,
      updated_at: p.updated_at || p.created_at,
      created_at: p.created_at
    };
    await writeNode('proj', projectId, projNode);
    counts.projects += 1;

    // Migrate memories
    for (const m of p.memories || []) {
      await gRemember(userId, m.memory, {
        project_id: projectId,
        source: m.source || 'unknown',
        tags: m.tags || [],
        decisions: []
      });
      // Preserve original id if possible
      counts.memories += 1;
    }

    // Migrate decisions
    for (const d of p.decisions || []) {
      await gAddDecision(userId, d, { project_id: projectId, source: 'migrated' });
      counts.decisions += 1;
    }

    // Migrate blockers
    for (const b of p.blockers || []) {
      await gAddBlocker(userId, b, { project_id: projectId, agent: 'migrated' });
      counts.blockers += 1;
    }

    // Migrate tasks
    for (const t of p.tasks || []) {
      const created = await gCreateTask(userId, t.task, {
        project_id: projectId,
        from_agent: t.from_agent,
        to_agent: t.to_agent,
        context: t.context,
        data: t.data || {},
        depends_on: t.depends_on || []
      });
      if (t.status === 'done' && created.ok) {
        await gCompleteTask(userId, created.id, t.result, t.completed_by || 'unknown');
      }
      counts.tasks += 1;
    }

    // Migrate events
    for (const e of p.events || []) {
      await gRecordEvent(userId, { agent: e.agent, action: e.action, details: e.details, data: e.data }, { project_id: projectId });
      counts.events += 1;
    }

    // Migrate claims
    for (const [resource, c] of Object.entries(p.claims || {})) {
      await gClaimResource(userId, resource, c.agent, {
        project_id: projectId,
        note: c.note,
        ttl_minutes: 60
      });
      counts.claims += 1;
    }

    // Migrate approvals
    for (const a of p.approvals || []) {
      await gRequestApproval(userId, a.action, a.requested_by, {
        project_id: projectId,
        details: a.details,
        data: a.data || {},
        ttl_minutes: 1440
      });
      counts.approvals += 1;
    }

    // Migrate integrations
    for (const [name, int] of Object.entries(p.integrations || {})) {
      await gSetIntegration(userId, projectId, name, int.type, int.capabilities || []);
    }
  }

  return { ok: true, migrated: counts };
}

/* ------------------------------------------------------------------ */
/*  HEALTH                                                            */
/* ------------------------------------------------------------------ */

export async function gHealth() {
  let dirWritable = false;
  let nodeCount = 0;
  let dir = null;
  try {
    dir = await ensureGraphifyOut();
    const test = path.join(dir, '.write_test');
    await fs.writeFile(test, 'ok', { mode: 0o600 });
    await fs.unlink(test);
    dirWritable = true;
    const files = await fs.readdir(dir);
    nodeCount = files.filter(f => f.startsWith('axon_') && f.endsWith('.json')).length;
  } catch { /* ignore */ }

  return {
    storage_backend: 'graphify_knowledge_graph',
    graphify_out: dir || (await getGraphifyDir().catch(() => null)),
    candidate_dirs: candidateDirs(),
    dir_writable: dirWritable,
    total_nodes: nodeCount,
    old_state_path: path.join(os.homedir(), '.handoff-hub')
  };
}

/* ------------------------------------------------------------------ */
/*  GRAPH EDGES — explicit relationships between graph nodes          */
/* ------------------------------------------------------------------ */

async function edgePath(id) {
  const dir = await getGraphifyDir();
  return path.join(dir, `axon_edge_${id}.json`);
}

async function writeEdge(id, data) {
  await ensureGraphifyOut();
  const file = await edgePath(id);
  const content = JSON.stringify({ ...data, id, at: data.at ?? new Date().toISOString() }, null, 2);
  await writeFileEnsured(file, content);
  return file;
}

async function readEdge(id) {
  try {
    const raw = await fs.readFile(await edgePath(id), 'utf8');
    return JSON.parse(raw);
  } catch { return null; }
}

async function deleteEdge(id) {
  try { await fs.unlink(await edgePath(id)); } catch { /* file may not exist */ }
}

async function listEdges() {
  const dir = await ensureGraphifyOut();
  let files = [];
  try { files = await fs.readdir(dir); } catch { return []; }
  return files
    .filter(f => f.startsWith('axon_edge_') && f.endsWith('.json'))
    .map(f => f.slice('axon_edge_'.length, -'.json'.length));
}

async function readAllEdges() {
  const ids = await listEdges();
  const out = [];
  for (const id of ids) {
    const edge = await readEdge(id);
    if (edge) out.push(edge);
  }
  return out;
}

/**
 * Create a directed, labelled edge from one graph node to another.
 * Relationship examples: "mentions", "blocks", "decides", "belongs_to",
 * "handed_to", "approves", "integrates_with".
 */
export async function gAddEdge(userId, sourceId, targetId, relationship, opts = {}) {
  const { project_id = 'default', data = {} } = opts;
  const id = `edge_${crypto.randomUUID()}`;
  await writeEdge(id, {
    source_id: sourceId,
    target_id: targetId,
    relationship,
    project_id,
    user_id: userId,
    data,
  });
  return { ok: true, id };
}

/**
 * List edges, optionally filtered by source node, target node, or relationship.
 */
export async function gListEdges(userId, opts = {}) {
  const { source_id, target_id, relationship, project_id = 'default' } = opts;
  const edges = await readAllEdges();
  return edges.filter(e => e.user_id === userId && e.project_id === project_id
    && (!source_id || e.source_id === source_id)
    && (!target_id || e.target_id === target_id)
    && (!relationship || e.relationship === relationship));
}

/**
 * Traverse the graph from a node, following outgoing edges of a given
 * relationship up to `depth` hops. Returns the reachable node ids and the
 * edges followed.
 */
export async function gGraphTraverse(userId, nodeId, relationship, opts = {}) {
  const { depth = 1, project_id = 'default' } = opts;
  const visited = new Set([nodeId]);
  const frontier = [nodeId];
  const path = [];
  let hops = 0;

  while (frontier.length && hops < depth) {
    const next = [];
    const edges = await gListEdges(userId, { project_id, relationship });
    for (const current of frontier) {
      for (const e of edges) {
        if (e.source_id !== current) continue;
        if (visited.has(e.target_id)) continue;
        visited.add(e.target_id);
        next.push(e.target_id);
        path.push({ from: current, to: e.target_id, relationship: e.relationship, edge_id: e.id });
      }
    }
    frontier.length = 0;
    frontier.push(...next);
    hops += 1;
  }

  return { ok: true, start: nodeId, hops, reachable: [...visited].filter(id => id !== nodeId), path };
}

function extractSummary(text, maxLen = 160) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const sentence = (clean.match(/^[^.!?]+[.!?]?/) || [clean])[0].trim();
  if (sentence.length <= maxLen) return sentence;
  return sentence.slice(0, maxLen - 1) + '…';
}
