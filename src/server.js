/**
 * server.js — Axon MCP server with Graphify knowledge-graph as PRIMARY storage.
 *
 * All memory data (memories, decisions, blockers, tasks, events, claims,
 * approvals, integrations, projects) is stored as Graphify graph nodes.
 * The old text-based Supabase/local-JSON storage has been removed.
 *
 * OAuth/user data remains in Supabase (oauth-store.js, auth.js).
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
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
} from './store.js';
import { githubGetFile, githubCommitFile, githubCommitFiles, vercelGetLatestDeployment, vercelTriggerRedeploy } from './integrations.js';
import { runHealthCheck } from './worker.js';
import { listOAuthClients, revokeOAuthSessions } from './oauth-store.js';
import { startCanvaOAuth, canvaListDesigns, canvaGetDesign, canvaCreateDesign } from './canva.js';
import { assertOwner } from './owner.js';
import { registerFeatureTools, applyRuntimeAllowlist, requireApproval } from './features.js';
import { linkPortalAccount, connectedApps, appListTools, appCallTool } from './apps.js';

const projectId = z.string().min(1).optional().describe('Optional. Leave this out unless the user chose or named a project (for example "save this to my X project"); then pass that project id from list_projects. Omitted means the normal private memory pool. Projects never mix with each other or with the normal pool, and are never shared with another user.');
const agentName = z.string().min(1).describe('Name of the calling AI agent, e.g. claude or chatgpt');
const appName = z.enum(['supabase', 'vercel', 'canva']);
const text = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });

const GRAPHIFY_OUT = process.env.GRAPHIFY_OUT || path.join(os.homedir(), '.graphify-out');

async function ensureGraphifyOut() {
  try { await fs.mkdir(GRAPHIFY_OUT, { recursive: true }); } catch { /* may exist */ }
  try { await fs.chmod(GRAPHIFY_OUT, 0o700); } catch { /* chmod may not be available */ }
}

export function createServer(userId) {
  const server = new McpServer({ name: 'handoff-hub', version: '0.27.0' });

  /* ========================================================================
     GRAPHIFY MEMORY — PRIMARY storage (replaces old text-based remember/recall)
     ======================================================================== */

  // g_remember — save memory as graph node
  server.tool('g_remember', 'Save durable context to the Graphify knowledge graph. The memory is stored as a graph node with tagged edges to projects, decisions, and agents. Later recalls traverse edges rather than scanning full text — dramatically less token consumption. Call proactively when you learn a fact another session or AI will need.', {
    project_id: projectId,
    memory: z.string().min(1),
    source: z.string().optional(),
    tags: z.array(z.string()).optional(),
    decisions: z.array(z.string()).optional()
  }, async input => {
    const result = await gRemember(userId, input.memory, {
      project_id: input.project_id ?? 'default',
      source: input.source ?? 'unknown',
      tags: input.tags ?? [],
      decisions: input.decisions ?? []
    });
    return text(result.ok ? { id: result.id, node: result.node, method: 'graphify_knowledge_graph' } : { error: result.error });
  });

  // g_recall — recall memory via token-overlap across graph nodes
  server.tool('g_recall', 'Retrieve Graphify knowledge-graph memory ranked by token-overlap similarity to the query. Returns compact graph-node rows instead of full text — pass verbose:true for raw records. Falls back to recency when the query is empty.', {
    project_id: projectId,
    query: z.string().optional(),
    limit: z.number().int().min(1).max(50).optional(),
    verbose: z.boolean().optional()
  }, async ({ project_id, query = '', limit = 10, verbose = false }) => {
    const result = await gRecall(userId, query, { project_id: project_id ?? 'default', limit, verbose });
    return text(result.ok ? { query, method: result.method, count: result.count, results: result.results } : { error: result.error });
  });

  // g_add_decision
  server.tool('g_add_decision', 'Record an architectural decision as a graph node. Decisions are linked to memories and can be checked for conflicts.', {
    project_id: projectId,
    decision: z.string().min(1),
    source: z.string().optional(),
    tags: z.array(z.string()).optional()
  }, async input => {
    const result = await gAddDecision(userId, input.decision, {
      project_id: input.project_id ?? 'default',
      source: input.source ?? 'unknown',
      tags: input.tags ?? []
    });
    return text(result.ok ? { id: result.id, node: result.node } : { error: result.error });
  });

  // g_list_decisions
  server.tool('g_list_decisions', 'List all active decisions for a project from the graph.', {
    project_id: projectId
  }, async ({ project_id }) => {
    const decisions = await gListDecisions(userId, { project_id: project_id ?? 'default' });
    return text(decisions);
  });

  // g_add_blocker
  server.tool('g_add_blocker', 'Add one blocker to your private project state as a graph node.', {
    project_id: projectId,
    blocker: z.string().min(1),
    agent: z.string().min(1).optional()
  }, async input => {
    const result = await gAddBlocker(userId, input.blocker, {
      project_id: input.project_id ?? 'default',
      agent: input.agent ?? 'unknown'
    });
    return text(result.ok ? { id: result.id, node: result.node } : { error: result.error });
  });

  // g_list_blockers
  server.tool('g_list_blockers', 'List all open blockers for a project from the graph.', {
    project_id: projectId
  }, async ({ project_id }) => {
    const blockers = await gListBlockers(userId, { project_id: project_id ?? 'default' });
    return text(blockers);
  });

  // g_resolve_blocker
  server.tool('g_resolve_blocker', 'Resolve (close) a blocker graph node by id.', {
    project_id: projectId,
    blocker_id: z.string().min(1)
  }, async ({ project_id, blocker_id }) => {
    const result = await gResolveBlocker(userId, blocker_id);
    return text(result.ok ? { id: result.id } : { error: result.error });
  });

  /* ========================================================================
     GRAPHIFY TASKS / HANDOFFS — PRIMARY (replaces old hand_off_task etc.)
     ======================================================================== */

  // g_create_task
  server.tool('g_create_task', 'Hand a concrete piece of work to another AI agent as a graph edge. The edge carries task context, dependencies, and status; the receiving agent traverses incoming edges to find actionable work.', {
    project_id: projectId,
    agent: z.string().min(1),
    to_agent: z.string().min(1),
    task: z.string().min(1),
    context: z.string().optional(),
    data: z.record(z.any()).optional(),
    depends_on: z.array(z.string().min(1)).optional()
  }, async input => {
    const result = await gCreateTask(userId, {
      project_id: input.project_id ?? 'default',
      from_agent: input.agent,
      to_agent: input.to_agent,
      task: input.task,
      context: input.context,
      data: input.data || {},
      depends_on: input.depends_on ?? []
    });
    return text(result.ok ? { id: result.id, node: result.node, method: 'graphify_knowledge_graph' } : { error: result.error });
  });

  // g_list_tasks
  server.tool('g_list_tasks', 'List handoff graph edges directed to you. Defaults to actionable (unblocked, pending) edges.', {
    project_id: projectId,
    agent: z.string().min(1),
    include_done: z.boolean().optional(),
    include_blocked: z.boolean().optional()
  }, async ({ project_id, agent, include_done = false, include_blocked = false }) => {
    const tasks = await gListTasks(userId, { project_id: project_id ?? 'default', agent, include_done, include_blocked });
    return text(tasks);
  });

  // g_complete_task
  server.tool('g_complete_task', 'Mark a handed-off task as done. Put the factual outcome in data as real JSON fields.', {
    project_id: projectId,
    task_id: z.string().min(1),
    result: z.string().min(1),
    agent: z.string().min(1)
  }, async input => {
    const result = await gCompleteTask(userId, input.task_id, input.result, input.agent);
    return text(result.ok ? { id: result.id, node: result.node } : { error: result.error });
  });

  /* ========================================================================
     GRAPHIFY EVENTS — PRIMARY (replaces old record_event/recent_events)
     ======================================================================== */

  // g_record_event
  server.tool('g_record_event', 'Log a meaningful completed action as a graph event node so another AI agent can continue without manual re-explanation.', {
    project_id: projectId,
    agent: z.string().min(1),
    action: z.string().min(1),
    details: z.string().optional(),
    data: z.record(z.any()).optional()
  }, async input => {
    const result = await gRecordEvent(userId, {
      agent: input.agent,
      action: input.action,
      details: input.details,
      data: input.data || {}
    }, { project_id: input.project_id ?? 'default' });
    return text(result.ok ? { id: result.id, node: result.node } : { error: result.error });
  });

  // g_list_events
  server.tool('g_list_events', 'Read recent private cross-agent activity as graph event nodes.', {
    project_id: projectId,
    limit: z.number().int().min(1).max(100).optional()
  }, async ({ project_id, limit = 20 }) => {
    const events = await gListEvents(userId, { project_id: project_id ?? 'default', limit });
    return text(events);
  });

  /* ========================================================================
     GRAPHIFY PROJECT STATE — PRIMARY (replaces old get_project_state etc.)
     ======================================================================== */

  // g_get_project_state
  server.tool('g_get_project_state', 'Read your private project state from the Graphify knowledge graph — summary, decisions, blockers, tasks, events, memories, integrations.', {
    project_id: projectId
  }, async ({ project_id }) => {
    const state = await gGetProjectState(userId, project_id ?? 'default');
    return text(state);
  });

  // g_update_project_state
  server.tool('g_update_project_state', 'Update private project status in the Graphify graph.', {
    project_id: projectId,
    summary: z.string().min(1),
    decisions: z.array(z.string()).optional(),
    blockers: z.array(z.string()).optional(),
    agent: z.string().min(1).optional()
  }, async input => {
    const result = await gUpdateProjectState(userId, input.project_id ?? 'default', {
      summary: input.summary,
      decisions: input.decisions,
      blockers: input.blockers,
      agent: input.agent
    });
    return text(result.ok ? { project_id: result.project_id } : { error: result.error });
  });

  /* ========================================================================
     GRAPHIFY CLAIMS / APPROVALS / INTEGRATIONS
     ======================================================================== */

  // g_claim_resource
  server.tool('g_claim_resource', 'Take an advisory lock on a file, task or deployment as a graph claim node.', {
    project_id: projectId,
    agent: agentName,
    resource: z.string().min(1),
    note: z.string().optional(),
    ttl_minutes: z.number().int().min(1).max(1440).optional()
  }, async input => {
    const result = await gClaimResource(userId, input.resource, input.agent, {
      project_id: input.project_id ?? 'default',
      note: input.note,
      ttl_minutes: input.ttl_minutes ?? 60
    });
    return text(result.ok ? { id: result.id, node: result.node } : { error: result.error });
  });

  // g_list_claims
  server.tool('g_list_claims', 'List active resource claims for a project.', {
    project_id: projectId
  }, async ({ project_id }) => {
    const claims = await gListClaims(userId, project_id ?? 'default');
    return text(claims);
  });

  // g_release_claim
  server.tool('g_release_claim', 'Release a claim you hold.', {
    project_id: projectId,
    agent: agentName,
    claim_id: z.string().min(1),
    force: z.boolean().optional()
  }, async input => {
    const result = await gReleaseClaim(userId, input.claim_id, input.agent, input.force ?? false);
    return text(result.ok ? { id: result.id } : { error: result.error });
  });

  // g_request_approval
  server.tool('g_request_approval', 'Record that an action needs approval as a graph approval node.', {
    project_id: projectId,
    agent: agentName,
    action: z.string().min(1),
    details: z.string().optional(),
    data: z.record(z.any()).optional(),
    ttl_minutes: z.number().int().min(1).max(10080).optional()
  }, async input => {
    const result = await gRequestApproval(userId, input.action, input.agent, {
      project_id: input.project_id ?? 'default',
      details: input.details,
      data: input.data || {},
      ttl_minutes: input.ttl_minutes ?? 1440
    });
    return text(result.ok ? { id: result.id, node: result.node } : { error: result.error });
  });

  // g_list_approvals
  server.tool('g_list_approvals', 'List approval records, newest first.', {
    project_id: projectId,
    status: z.enum(['pending', 'approved', 'denied']).optional()
  }, async ({ project_id, status }) => {
    const approvals = await gListApprovals(userId, project_id ?? 'default', status);
    return text(approvals);
  });

  // g_decide_approval
  server.tool('g_decide_approval', 'Approve or deny a pending approval graph node.', {
    project_id: projectId,
    agent: agentName,
    approval_id: z.string().min(1),
    decision: z.enum(['approve', 'deny']),
    human_confirmed: z.boolean().optional(),
    reason: z.string().optional()
  }, async input => {
    const result = await gDecideApproval(userId, input.approval_id, input.decision, input.agent, input.human_confirmed ?? false, input.reason ?? '');
    return text(result.ok ? { id: result.id, node: result.node } : { error: result.error });
  });

  // g_set_integration
  server.tool('g_set_integration', 'Register an integration available to a private Axon project as a graph node.', {
    project_id: projectId,
    name: z.string().min(1),
    type: z.string().min(1),
    capabilities: z.array(z.string()).optional()
  }, async input => {
    const result = await gSetIntegration(userId, input.project_id ?? 'default', input.name, input.type, input.capabilities ?? []);
    return text(result.ok ? { id: result.id } : { error: result.error });
  });

  // g_list_integrations
  server.tool('g_list_integrations', 'List integrations for a project.', {
    project_id: projectId
  }, async ({ project_id }) => {
    const integrations = await gListIntegrations(userId, project_id ?? 'default');
    return text(integrations);
  });

  /* ========================================================================
     GRAPHIFY SYNC CONTEXT — PRIMARY fast-path handoff
     ======================================================================== */

  // g_sync_context
  server.tool('g_sync_context', 'Fast, compact handoff fetch from the Graphify graph. One call returns typed state (summary, decisions, blockers, pending tasks, durable memories, recent events, claims, approvals), deduplicated and kept under a token budget.', {
    project_id: projectId,
    agent: z.string().min(1).optional(),
    since_version: z.number().int().optional(),
    budget_tokens: z.number().int().min(200).max(8000).optional()
  }, async ({ project_id, agent, since_version, budget_tokens = 1200 }) => {
    const packet = await gSyncContext(userId, project_id ?? 'default', {
      sinceVersion: since_version ?? null,
      version: 0,
      agent: agent ?? null,
      budgetTokens: budget_tokens
    });
    return text(packet);
  });

  /* ========================================================================
     GRAPHIFY MIGRATION — convert old Supabase data to Graphify nodes
     ======================================================================== */

  // g_migrate — one-time migration from old state to Graphify
  server.tool('g_migrate', 'Migrate all existing project data from the old centralized state (Supabase/local JSON) into Graphify graph nodes. Run once per user. After migration, the old state is deprecated.', {
    project_id: projectId,
    old_state: z.string().optional().describe('JSON string of the old state document to migrate. If omitted, reads from the local state file.')
  }, async ({ project_id, old_state }) => {
    let oldState;
    if (old_state) {
      try { oldState = JSON.parse(old_state); } catch { return text({ error: 'Invalid old_state JSON' }); }
    } else {
      // Try to read from local state file
      const localFile = path.join(os.homedir(), '.handoff-hub', `state-${userId}.json`);
      try {
        const raw = await fs.readFile(localFile, 'utf8');
        oldState = JSON.parse(raw);
      } catch {
        return text({ error: 'No old state found to migrate. Pass old_state JSON or ensure ~/.handoff-hub/state-<userId>.json exists.' });
      }
    }
    const result = await migrateFromOldState(userId, oldState);
    return text(result);
  });

  /* ========================================================================
     SYSTEM / HEALTH
     ======================================================================== */

  // g_health
  server.tool('g_health', 'Check the Graphify knowledge-graph backend health: storage directory, node count, writability.', {}, async () => {
    return text(await gHealth());
  });

  // g_add_edge — create a directed labelled relationship between two graph nodes
  server.tool('g_add_edge', 'Create a directed, labelled edge from one Graphify node to another (e.g. "mentions", "blocks", "decides", "belongs_to", "handed_to", "approves", "integrates_with"). This is what makes the memory a real graph — nodes reference each other instead of living in one flat document.', { user_id: z.string().min(1).optional(), source_id: z.string().min(1), target_id: z.string().min(1), relationship: z.string().min(1), project_id: z.string().optional(), data: z.record(z.any()).optional() }, async input => text(await gAddEdge(userId, input.source_id, input.target_id, input.relationship, { project_id: input.project_id ?? 'default', data: input.data || {} })));

  // g_list_edges — list graph edges with optional filters
  server.tool('g_list_edges', 'List Graphify edges for a project. Filter by source node, target node, or relationship label to traverse the knowledge graph.', { project_id: z.string().optional(), source_id: z.string().optional(), target_id: z.string().optional(), relationship: z.string().optional() }, async input => text(await gListEdges(userId, { project_id: input.project_id ?? 'default', source_id: input.source_id, target_id: input.target_id, relationship: input.relationship })));

  // g_graph_traverse — traverse the graph from a node
  server.tool('g_graph_traverse', 'Traverse the Graphify knowledge graph from a node, following outgoing edges of a given relationship up to a depth limit. Returns reachable nodes and the path followed — the core graph-traversal operation.', { start_id: z.string().min(1), relationship: z.string().min(1), depth: z.number().int().min(1).max(5).optional(), project_id: z.string().optional() }, async input => text(await gGraphTraverse(userId, input.start_id, input.relationship, { depth: input.depth ?? 1, project_id: input.project_id ?? 'default' })));

  /* ========================================================================
     OAUTH / APP CONNECTIONS (unchanged — not memory data)
     ======================================================================== */

  server.tool('list_oauth_clients', 'List the AI apps (OAuth clients) that currently have active access to your account, with active token counts.', {}, async () => text(await listOAuthClients(userId)));
  server.tool('revoke_oauth_sessions', 'Revoke all OAuth access/refresh tokens for your account, optionally limited to one client_id.', { client_id: z.string().min(1).optional() }, async ({ client_id }) => text(await revokeOAuthSessions(userId, client_id ?? null)));

  server.tool('canva_connect', 'Start the one-time Canva OAuth connection for Axon. Returns a Canva authorization URL; no Canva credential is exposed.', {}, async () => text(await startCanvaOAuth(userId)));
  server.tool('canva_list_designs', 'List Canva designs through Axon.', { query: z.string().optional() }, async ({ query = '' }) => text(await canvaListDesigns(userId, query)));
  server.tool('canva_get_design', 'Read Canva design metadata through Axon.', { design_id: z.string().min(1) }, async ({ design_id }) => text(await canvaGetDesign(userId, design_id)));
  server.tool('canva_create_design', 'Create a Canva design through Axon.', { input: z.record(z.any()) }, async ({ input }) => text(await canvaCreateDesign(userId, input)));

  /* Owner-only GitHub / Vercel integrations */
  server.tool('github_get_file', 'Read a file from an allowlisted GitHub repository. Owner-only.', { repository: z.string().min(1), path: z.string().min(1), branch: z.string().optional() }, async input => { assertOwner(userId, 'github_get_file'); await applyRuntimeAllowlist(); return text(await githubGetFile(input)); });
  server.tool('github_commit_file', 'Create or replace a file in an allowlisted GitHub repository. Owner-only.', { repository: z.string().min(1), path: z.string().min(1), content: z.string(), message: z.string().min(1), branch: z.string().optional(), sha: z.string().optional() }, async input => { assertOwner(userId, 'github_commit_file'); await applyRuntimeAllowlist(); return text(await githubCommitFile(input)); });
  server.tool('github_commit_files', 'Atomically commit multiple files to an allowlisted GitHub repository. Owner-only.', { repository: z.string().min(1), files: z.array(z.object({ path: z.string().min(1), content: z.string() })).min(1), message: z.string().min(1), branch: z.string().optional() }, async input => { assertOwner(userId, 'github_commit_files'); await applyRuntimeAllowlist(); return text(await githubCommitFiles(input)); });
  server.tool('vercel_get_deployment', 'Read the latest deployment status for an allowlisted Vercel project. Owner-only.', { projectId: z.string().min(1), target: z.string().optional() }, async input => { assertOwner(userId, 'vercel_get_deployment'); await applyRuntimeAllowlist(); return text(await vercelGetLatestDeployment(input)); });
  server.tool('vercel_trigger_redeploy', 'Trigger a redeploy on an allowlisted Vercel project. Owner-only.', { projectId: z.string().min(1), deploymentId: z.string().optional(), name: z.string().optional(), target: z.string().optional(), approval_id: z.string().optional() }, async ({ approval_id, ...input }) => { assertOwner(userId, 'vercel_trigger_redeploy'); await applyRuntimeAllowlist(); await requireApproval(userId, 'redeploy', approval_id, `redeploy:${input.projectId}`); return text(await vercelTriggerRedeploy(input)); });

  /* Portal linking */
  server.tool('link_portal_account', 'Link this Axon account to your portal account using the one-time code shown in the AI apps section of the portal dashboard.', { code: z.string().min(4) }, async ({ code }) => text(await linkPortalAccount(userId, code)));
  server.tool('connected_apps', 'List the apps (Supabase, Vercel, Canva) connected to your portal account.', {}, async () => text(await connectedApps(userId)));
  server.tool('app_list_tools', 'List the tools a connected app (supabase, vercel, canva) offers.', { provider: appName, tool_name: z.string().optional() }, async ({ provider, tool_name }) => text(await appListTools(userId, provider, tool_name)));
  server.tool('app_call_tool', 'Call a tool on a connected app as you, using your own connection.', { provider: appName, tool: z.string().min(1), arguments: z.record(z.any()).optional() }, async ({ provider, tool, arguments: args }) => text(await appCallTool(userId, provider, tool, args ?? {})));

  /* Health check */
  server.tool('run_health_check', 'Run the autonomous read-only health check now.', { project_id: projectId, agent: z.string().optional() }, async ({ project_id, agent }) => text(await runHealthCheck(userId, { project_id, agent: agent ?? 'on-demand' })));

  registerFeatureTools(server, userId);
  return server;
}
