import Link from "next/link";
import { ShieldCheck, Bot, FolderKanban, Activity, Clock, Loader2, Search, Settings, Info } from "lucide-react";
import { getProjects, getHubOverview, getClaims, getApprovals, getIntegrations } from "../../lib/data";
import { ago } from "../../lib/format";

function Kpi({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="hub-tools-kpi">
      <p className="text-xs text-zinc-500 uppercase tracking-wider">{label}</p>
      <p className="text-2xl font-bold text-zinc-100">{value}</p>
      {hint && <p className="text-xs text-zinc-500 mt-1">{hint}</p>}
    </div>
  );
}

export default async function HubTools({ token }: { token: string }) {
  const projectsData = await getProjects(token).catch(() => ({ hubs: [] }));
  const hubs = (projectsData.hubs ?? []).map((h: any) => ({
    hub_user_id: h.hub_user_id,
    allowlist: h.allowlist ?? { vercel: [], github: [] },
    status: h.status ?? "active",
  }));

  // Compute workload
  const tasksData = await getHubOverview(token).catch(() => ({}));
  const allTasks = tasksData.tasks || [];
  const doneIds = new Set(allTasks.filter((t: any) => t.status === "done").map((t: any) => t.id));
  const workload = hubs.map(h => {
    const agentTasks = allTasks.filter((t: any) => t.to_agent === h.hub_user_id);
    const pending = agentTasks.filter((t: any) => t.status !== "done").length;
    const done = agentTasks.filter((t: any) => t.status === "done").length;
    const blocked = agentTasks.filter((t: any) => {
      const deps = t.depends_on || [];
      return deps.some((d: any) => !doneIds.has(d));
    }).length;
    return { hub_user_id: h.hub_user_id, pending, done, blocked };
  });

  // Allowlist
  const allowlistData = hubs.map(h => ({
    hub_user_id: h.hub_user_id,
    vercel: h.allowlist.vercel ?? [],
    github: h.allowlist.github ?? [],
  }));

  // Claims
  const claimsData = await getClaims(token).catch(() => ({ claims: [] }));
  const claims = claimsData.claims ?? [];

  // Approvals
  const approvalsData = await getApprovals(token).catch(() => ({ approvals: [] }));
  const approvals = approvalsData.approvals ?? [];

  // Integrations
  const integrationsData = await getIntegrations(token).catch(() => ({ integrations: [] }));
  const integrations = integrationsData.integrations ?? [];

  return (
    <div className="axon-page space-y-6">
      <section className="axon-page-heading">
        <div>
          <p className="axon-eyebrow">Hub control</p>
          <h1>Hub Tools &amp; Control</h1>
          <p>Allowlists, workload, claims, approvals, health checks, and context briefs.</p>
        </div>
      </section>

      {/* Security Allowlist */}
      <div className="card">
        <p className="hub-tools-eyebrow mb-1">Security allowlist</p>
        <h3 className="text-sm font-semibold text-zinc-400 mb-1">Permitted integrations &amp; repos</h3>
        <p className="text-xs text-zinc-400 mb-4">Changes apply instantly without redeploying the Hub.</p>
        <div className="space-y-4">
          {allowlistData.map((a: any, i: number) => (
            <div key={i} className="space-y-3">
              <div className="flex items-center gap-2 mb-1">
                <Search className="h-4 w-4 text-zinc-400"/> Vercel Projects
                <span className="text-xs text-zinc-500">({a.vercel.length})</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {a.vercel.map((p: any, j: number) => (
                  <span key={j} className="text-[10px] text-zinc-500 capitalize">{p}</span>
                ))}
              </div>
              <div className="flex items-center gap-2 mb-1">
                <Search className="h-4 w-4 text-zinc-400"/> GitHub Repos
                <span className="text-xs text-zinc-500">({a.github.length})</span>
              </div>
              {a.github.map((r: any, j: number) => (
                <span key={j} className="text-[10px] text-zinc-500">{r}</span>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* Dispatched tasks */}
      <div className="card">
        <p className="hub-tools-eyebrow mb-1">Dispatched tasks</p>
        <h3 className="text-sm font-semibold text-zinc-400 mb-3">AI workload</h3>
        {workload.length === 0 ? (
          <p className="text-xs text-zinc-500 py-3">No handed-off tasks recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>AI</th>
                  <th>Pending</th>
                  <th>Done</th>
                  <th>Blocked</th>
                </tr>
              </thead>
              <tbody>
                {workload.map((w: any, i: number) => (
                  <tr key={i}>
                    <td className="text-zinc-400">{w.hub_user_id?.split("-")[0] || "?"}</td>
                    <td>{w.pending}</td>
                    <td>{w.done}</td>
                    <td>{w.blocked}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* System locks */}
        <div className="card mt-4">
          <p className="hub-tools-eyebrow mb-1">System locks</p>
          <h3 className="text-sm font-semibold text-zinc-400 mb-3">Active claims ({claims.length})</h3>
          {claims.length === 0 ? (
            <p className="text-xs text-zinc-500 py-3">No active resource claims.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Resource</th>
                    <th>Agent</th>
                    <th>Expires</th>
                  </tr>
                </thead>
                <tbody>
                  {claims.map((c: any, i: number) => (
                    <tr key={i}>
                      <td className="text-zinc-400">{c.resource}</td>
                      <td className="text-zinc-400">{c.agent}</td>
                      <td>{c.expires_at ? new Date(c.expires_at).toLocaleDateString() : "never"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Approvals queue */}
        <div className="card mt-4">
          <p className="hub-tools-eyebrow mb-1">Action decisions</p>
          <h3 className="text-sm font-semibold text-zinc-400 mb-3">Approvals queue</h3>
          {approvals.length === 0 ? (
            <p className="text-xs text-zinc-500">No pending approval requests.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Action</th>
                    <th>Requested by</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {approvals.map((a: any, i: number) => (
                    <tr key={i}>
                      <td className="text-zinc-400">{a.action}</td>
                      <td className="text-zinc-400">{a.requested_by}</td>
                      <td>
                        <span className={a.status === "pending" ? "badge" : a.status === "approved" ? "badge" : "badge"}>
                          {a.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* System telemetry */}
        <div className="card mt-4">
          <p className="hub-tools-eyebrow mb-1">System telemetry</p>
          <h3 className="text-sm font-semibold text-zinc-400">Health &amp; deploy checks</h3>
          {hubs.length === 0 ? (
            <p className="text-xs text-zinc-500">No health checks recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {hubs.map((h: any, i: number) => (
                <div key={i} className="flex items-center gap-2 text-xs text-zinc-500">
                  <ShieldCheck className="h-4 w-4 text-zinc-400" />
                  <span>{h.hub_user_id?.split("-")[0] || "?"}:</span> {h.status}</div>
              ))}
            </div>
          )}
        </div>

        {/* Context sync info */}
        <div className="card mt-4">
          <p className="hub-tools-eyebrow mb-1">Context sync</p>
          <h3 className="text-sm font-semibold text-zinc-400">Fast context bridge</h3>
          <p className="text-[11px] text-zinc-500 mt-3">
            AIs pass the last <code className="font-mono">v</code> as <code className="font-mono">since_version</code>. An unchanged state returns <code className="font-mono">changed:false</code> in a few tokens.
          </p>
        </div>
      </div>
    </div>
  );
}