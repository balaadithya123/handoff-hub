// Compact handoff packet for AI-to-AI context transfer.
// Typed records instead of prose: the next agent reads JSON fields directly, and the packet is
// deduplicated and capped by a token budget. The cursor is the account state version, so a poll
// with `since_version` returns {changed:false} in a few tokens when nothing was written.

export const DEFAULT_BUDGET = 1200;
export const estTokens = value => Math.ceil(JSON.stringify(value).length / 4);

const oneLine = (v, n) => {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  // Slice by code point so truncation never splits an emoji or a surrogate pair.
  const chars = Array.from(s);
  return chars.length > n ? `${chars.slice(0, n - 1).join('')}…` : s;
};

const dedupe = (rows, key) => {
  const seen = new Set();
  return rows.filter(row => {
    const k = key(row);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

export function buildSyncPacket(state, projectId = 'default', opts = {}) {
  const { sinceVersion = null, version = 0, agent = null, budgetTokens = DEFAULT_BUDGET } = opts;
  const p = state?.projects?.[projectId] || {};

  // Nothing written since the caller last synced: the cheapest possible answer.
  if (sinceVersion != null && version > 0 && Number(sinceVersion) === Number(version)) {
    return { v: version, changed: false, p: projectId };
  }

  const now = Date.now();
  const me = agent ? String(agent).trim().toLowerCase() : null;
  const doneIds = new Set((p.tasks || []).filter(t => t.status === 'done').map(t => t.id));

  const decisions = dedupe(
    (p.decisions || []).map(d => oneLine(d, 180)).filter(Boolean),
    d => d.toLowerCase()
  );
  let blockers = dedupe(
    (p.blockers || []).map(b => oneLine(b, 180)).filter(Boolean),
    b => b.toLowerCase()
  );

  let tasks = (p.tasks || [])
    .filter(t => t.status !== 'done')
    .map(t => {
      const deps = Array.isArray(t.depends_on) ? t.depends_on : [];
      const blockedBy = deps.filter(id => !doneIds.has(id));
      return {
        id: t.id,
        to: t.to_agent,
        from: t.from_agent,
        task: oneLine(t.task, 160),
        ...(t.data ? { data: t.data } : {}),
        ...(blockedBy.length ? { blocked_by: blockedBy } : {}),
        at: t.created_at
      };
    })
    // The caller's own work first, then unblocked work, then newest.
    .sort((a, b) =>
      Number(b.to === me) - Number(a.to === me) ||
      Number(Boolean(a.blocked_by)) - Number(Boolean(b.blocked_by)) ||
      String(b.at || '').localeCompare(String(a.at || ''))
    );
  tasks = dedupe(tasks, t => t.id || `${t.to}|${t.task}`);

  let events = dedupe(
    (p.events || []).map(e => ({
      at: e.at,
      by: e.agent || e.type || 'system',
      what: oneLine(e.action || e.type || '', 60),
      ...(e.details || e.summary || e.task || e.blocker
        ? { note: oneLine(e.details || e.summary || e.task || e.blocker, 160) }
        : {}),
      ...(e.data ? { data: e.data } : {})
    })),
    e => `${e.at}|${e.by}|${e.what}`
  );

  const claims = Object.entries(p.claims || {})
    .filter(([, c]) => c && (!c.expires_at || c.expires_at > new Date(now).toISOString()))
    .map(([resource, c]) => ({ r: resource, by: c.agent, until: c.expires_at }));
  const approvals = (p.approvals || [])
    .filter(a => a.status === 'pending' && (!a.expires_at || a.expires_at > new Date(now).toISOString()))
    .map(a => ({ id: a.id, action: a.action, by: a.requested_by }));
  const conflicts = (p.memories || [])
    .flatMap(m => (m.conflicts || []).map(c => ({ m: m.id, d: oneLine(c.decision, 120), s: c.severity })))
    .slice(0, 5);

  // Durable memories travel with the packet; the next AI does not need a separate recall call.
  let memories = dedupe(
    (p.memories || [])
      .map(m => ({
        id: m.id,
        text: oneLine(m.summary || m.memory, 220),
        ...(Array.isArray(m.tags) && m.tags.length ? { tags: m.tags.slice(0, 6) } : {})
      }))
      .filter(m => m.text),
    m => m.text.toLowerCase()
  ).slice(0, 8);

  let eventsOut = events.slice(0, 12);
  let decisionsOut = decisions.slice(0, 20);
  let tasksOut = tasks.slice(0, 20);

  const pack = () => ({
    v: version,
    changed: true,
    p: projectId,
    ...(oneLine(p.summary, 400) ? { summary: oneLine(p.summary, 400) } : {}),
    decisions: decisionsOut,
    blockers,
    tasks: tasksOut,
    memories,
    events: eventsOut,
    ...(claims.length ? { claims } : {}),
    ...(approvals.length ? { approvals } : {}),
    ...(conflicts.length ? { conflicts } : {}),
    counts: {
      mem: (p.memories || []).length,
      ev: (p.events || []).length,
      task: (p.tasks || []).length,
      pend: tasks.length
    }
  });

  // Drop the least valuable records first: oldest events, then oldest memories, then the tails.
  let packet = pack();
  while (estTokens(packet) > budgetTokens) {
    if (eventsOut.length) eventsOut = eventsOut.slice(0, -1);
    else if (memories.length) memories = memories.slice(0, -1);
    else if (decisionsOut.length > 3) decisionsOut = decisionsOut.slice(0, -1);
    else if (tasksOut.length > 1) tasksOut = tasksOut.slice(0, -1);
    else if (blockers.length) blockers = blockers.slice(0, -1);
    else break;
    packet = pack();
  }
  return packet;
}
