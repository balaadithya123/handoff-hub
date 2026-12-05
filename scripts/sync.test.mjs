// Small self-check for the compact handoff packet. Run: node --test scripts/sync.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSyncPacket, estTokens } from '../src/sync.js';

const state = {
  projects: {
    default: {
      summary: 'Building the portal',
      decisions: ['Use Supabase', 'use supabase', 'Ship on Friday'],
      blockers: ['Waiting on DNS'],
      claims: { 'src/app.tsx': { agent: 'claude', expires_at: new Date(Date.now() + 60_000).toISOString() } },
      approvals: [{ id: 'a1', action: 'redeploy:web', status: 'pending', requested_by: 'chatgpt' }],
      tasks: [
        { id: 't1', to_agent: 'chatgpt', from_agent: 'claude', task: 'Review PR', status: 'pending', created_at: '2026-12-01T00:00:00Z' },
        { id: 't2', to_agent: 'claude', from_agent: 'chatgpt', task: 'Write docs', status: 'pending', created_at: '2026-12-02T00:00:00Z' },
        { id: 't3', to_agent: 'chatgpt', from_agent: 'claude', task: 'Blocked work', status: 'pending', depends_on: ['t9'], created_at: '2026-12-03T00:00:00Z' },
        { id: 't4', to_agent: 'claude', from_agent: 'chatgpt', task: 'Done work', status: 'done', created_at: '2026-11-01T00:00:00Z' }
      ],
      events: [
        { id: 'e1', at: '2026-12-03T00:00:00Z', agent: 'claude', action: 'commit', data: { sha: 'abc123' } },
        { id: 'e1', at: '2026-12-03T00:00:00Z', agent: 'claude', action: 'commit', data: { sha: 'abc123' } }
      ],
      memories: [{ id: 'm1', memory: 'Use Supabase for auth', conflicts: [{ decision: 'Use Supabase', severity: 'possible' }] }]
    }
  }
};

test('unchanged cursor returns a tiny packet', () => {
  const p = buildSyncPacket(state, 'default', { sinceVersion: 7, version: 7 });
  assert.deepEqual(p, { v: 7, changed: false, p: 'default' });
});

test('deduplicates decisions and events, keeps typed data', () => {
  const p = buildSyncPacket(state, 'default', { version: 8, agent: 'Claude' });
  assert.equal(p.decisions.length, 2);
  assert.equal(p.events.length, 1);
  assert.equal(p.events[0].data.sha, 'abc123');
  assert.equal(p.changed, true);
});

test('caller tasks first, blocked tasks carry blocked_by', () => {
  const p = buildSyncPacket(state, 'default', { version: 8, agent: 'claude' });
  assert.equal(p.tasks[0].to, 'claude');
  assert.deepEqual(p.tasks.find(t => t.id === 't3').blocked_by, ['t9']);
  assert.ok(!p.tasks.some(t => t.id === 't4'));
});

test('carries durable memories in the packet', () => {
  const p = buildSyncPacket(state, 'default', { version: 8 });
  assert.equal(p.memories.length, 1);
  assert.equal(p.memories[0].text, 'Use Supabase for auth');
});

test('honours the token budget', () => {
  const big = structuredClone(state);
  big.projects.default.decisions = Array.from({ length: 200 }, (_, i) => `Decision number ${i} with a fairly long explanation`);
  big.projects.default.events = Array.from({ length: 100 }, (_, i) => ({ at: `2026-12-03T00:00:${String(i).padStart(2, '0')}Z`, agent: 'x', action: 'work', details: 'a long note '.repeat(20) }));
  const p = buildSyncPacket(big, 'default', { version: 9, budgetTokens: 400 });
  assert.ok(estTokens(p) <= 400, `packet used ${estTokens(p)} tokens`);
});
