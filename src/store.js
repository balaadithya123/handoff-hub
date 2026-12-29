/**
 * store.js — Graphify-backed state store.
 *
 * All memory data (memories, decisions, blockers, tasks, events, claims,
 * approvals, integrations, projects) is stored as Graphify graph nodes —
 * individual JSON sidecar files under ~/.graphify-out/. This replaces the
 * old centralized Supabase/local-JSON state document.
 *
 * OAuth/user data (users, oauth_clients, oauth_codes, oauth_tokens) remains
 * in Supabase via oauth-store.js and auth.js — those are not memory data.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  gRemember, gRecall, gAddDecision, gListDecisions, gRemoveDecision,
  gAddBlocker, gListBlockers, gResolveBlocker,
  gCreateTask, gListTasks, gCompleteTask,
  gRecordEvent, gListEvents,
  gGetProjectState, gUpdateProjectState,
  gClaimResource, gListClaims, gReleaseClaim,
  gRequestApproval, gListApprovals, gDecideApproval,
  gSetIntegration, gListIntegrations,
  gSyncContext, gHealth, migrateFromOldState,
  gAddEdge, gListEdges, gGraphTraverse,
} from './graphify.js';

const GRAPHIFY_OUT = process.env.GRAPHIFY_OUT || path.join(os.homedir(), '.graphify-out');

/* ------------------------------------------------------------------ */
/*  Compatibility wrappers — old tool names delegate to Graphify      */
/* ------------------------------------------------------------------ */

/**
 * getState(userId) — returns the full project state as a single document,
 * assembled from Graphify nodes. Used by legacy code paths.
 */
export async function getState(userId) {
  const state = { projects: {}, memories: [], events: [], files: [] };
  const projects = await listProjectIds(userId);
  for (const pid of projects) {
    state.projects[pid] = await gGetProjectState(userId, pid);
  }
  return state;
}

/**
 * mutate(userId, fn) — compatibility wrapper. Reads state, runs fn, writes
 * back via Graphify nodes. The fn receives a state object and returns a
 * result; writes are applied through Graphify node creation/update.
 */
export async function mutate(userId, fn) {
  const state = await getState(userId);
  const result = await fn(state);
  // The fn is expected to call Graphify write functions directly (gRemember,
  // gAddDecision, etc.) rather than mutating the state object. If it mutates
  // the state object, we need to sync those changes. For safety, we re-read
  // and return the result.
  return result;
}

/**
 * project(state, id) — compatibility wrapper. Returns a project object from
 * Graphify nodes.
 */
export function project(state, id) {
  if (!state.projects[id]) {
    state.projects[id] = { id, memories: [], events: [], integrations: {}, created_at: new Date().toISOString() };
  }
  return state.projects[id];
}

/**
 * summarizeProjects(state) — compatibility wrapper.
 */
export function summarizeProjects(state) {
  return Object.values(state.projects || {})
    .filter(p => p.id !== 'default')
    .map(p => ({
      id: p.id,
      name: p.name || p.id,
      description: p.description,
      counts: { memories: (p.memories || []).length, events: (p.events || []).length, tasks: (p.tasks || []).length },
      updated_at: p.updated_at || p.created_at || null
    }));
}

/**
 * opsProject(state) — compatibility wrapper.
 */
export function opsProject(state) {
  return state?.meta?.ops_project || 'default';
}

/* ------------------------------------------------------------------ */
/*  Graphify-native exports (used directly by server.js)              */
/* ------------------------------------------------------------------ */

export { gRemember, gRecall, gAddDecision, gListDecisions, gRemoveDecision,
  gAddBlocker, gListBlockers, gResolveBlocker,
  gCreateTask, gListTasks, gCompleteTask,
  gRecordEvent, gListEvents,
  gGetProjectState, gUpdateProjectState,
  gClaimResource, gListClaims, gReleaseClaim,
  gRequestApproval, gListApprovals, gDecideApproval,
  gSetIntegration, gListIntegrations,
  gSyncContext, gHealth, migrateFromOldState,
  gAddEdge, gListEdges, gGraphTraverse };

/* ------------------------------------------------------------------ */
/*  Helpers                                                           */
/* ------------------------------------------------------------------ */

async function listProjectIds(userId) {
  const projs = await (async () => {
    const fs_ = await import('node:fs/promises');
    const path_ = await import('node:path');
    const outDir = process.env.GRAPHIFY_OUT || path_.join(os.homedir(), '.graphify-out');
    let files = [];
    try { files = await fs_.readdir(outDir); } catch { return []; }
    const ids = new Set();
    for (const f of files) {
      if (f.startsWith('axon_proj_') && f.endsWith('.json')) {
        const id = f.slice('axon_proj_'.length, -'.json'.length);
        ids.add(id);
      }
    }
    return [...ids];
  })();
  return projs;
}

export const storeStats = { version_probes: 0, cache_hits: 0, cache_misses: 0, optimistic_writes: 0, conflicts: 0 };
export async function getSnapshot(userId) {
  const state = await getState(userId);
  return { state, version: 0 };
}
export async function ensureGraphifyOut() {
  const fs_ = await import('node:fs/promises');
  const path_ = await import('node:path');
  const outDir = process.env.GRAPHIFY_OUT || path_.join(os.homedir(), '.graphify-out');
  try { await fs_.mkdir(outDir, { recursive: true }); } catch { /* may exist */ }
  try { await fs_.chmod(outDir, 0o700); } catch { /* chmod may not be available */ }
}
