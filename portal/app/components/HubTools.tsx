import { Search } from "lucide-react";

interface AllowlistItem {
  vercel: string[];
  github: string[];
}

interface WorkloadItem {
  hub_user_id: string;
  pending: number;
  done: number;
  blocked: number;
}

export default async function HubTools({ token }: { token: string }) {
  // Mock data - in production these would come from APIs
  const claims = [
    { id: "1", title: "API Access", status: "pending", created: new Date(Date.now() - 2 * 60 * 60 * 1000) },
    { id: "2", title: "Database Permissions", status: "approved", created: new Date(Date.now() - 5 * 60 * 60 * 1000) },
  ];

  const approvals = [
    { id: "1", title: "Model Deployment", status: "pending" },
    { id: "2", title: "Data Pipeline", status: "rejected" },
  ];

  const workload: WorkloadItem[] = [
    { hub_user_id: "user-1", pending: 3, done: 12, blocked: 2 },
    { hub_user_id: "user-2", pending: 1, done: 7, blocked: 0 },
  ];

  const allowlistData: AllowlistItem[] = [
    { vercel: ["proj-alpha", "proj-beta"], github: ["repo1", "repo2"] },
    { vercel: ["proj-gamma"], github: [] },
  ];

  return (
    <section className="axon-page space-y-6">
      {/* KPI Summary Row */}
      <section className="stat-grid">
        <div className="metric">
          <div className="value">{workload.length}</div>
          <div className="label">Active Hubs</div>
        </div>
        <div className="metric">
          <div className="value">{claims.filter((c: any) => c.status === "pending").length}</div>
          <div className="label">Pending Claims</div>
        </div>
        <div className="metric">
          <div className="value">{approvals.filter((a: any) => a.status === "pending").length}</div>
          <div className="label">Pending Approvals</div>
        </div>
      </section>

      {/* Security Allowlist */}
      <section className="my-8">
        <p className="axon-eyebrow mb-2">Security allowlist</p>
        <h2 className="axon-section-heading">Permitted integrations &amp; repos</h2>
        <p className="text-sm text-soft mb-4">
          Changes apply instantly without redeploying the Hub.
        </p>

        {allowlistData.map((a: any, i: number) => (
          <div key={i} className="space-y-4">
            <div className="flex items-center gap-2 mb-1 text-sm color-main">
              <Search className="h-4 w-4 text-soft" /> Vercel Projects
              <span className="text-xs text-soft">({a.vercel.length})</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {a.vercel.map((p: any, j: number) => (
                <span key={j} className="text-xs text-soft">{p}</span>
              ))}
            </div>
            <div className="flex items-center gap-2 mb-1 text-sm color-main">
              <Search className="h-4 w-4 text-soft" /> GitHub Repos
              <span className="text-xs text-soft">({a.github.length})</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {a.github.map((r: any, j: number) => (
                <span key={j} className="text-xs text-soft">{r}</span>
              ))}
            </div>
          </div>
        ))}

        {/* Approval Status Summary */}
        <section className="mt-6 pt-4 border-t border-subtle">
          <p className="text-xs text-soft mb-3">Approval Status</p>
          <div className="flex gap-2">
            <span className="pill ok">pending</span>
            <span className="pill warn">approved</span>
            <span className="pill error">rejected</span>
          </div>
        </section>
      </section>

      {/* Dispatched Tasks */}
      <section className="my-8">
        <p className="axon-eyebrow mb-2">Dispatched tasks</p>
        <h2 className="axon-section-heading">AI workload</h2>

        {workload.length === 0 ? (
          <p className="text-xs text-soft py-3">No handed-off tasks recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-subtle">
              <thead className="bg-bg-card">
                <tr className="border-b border-subtle">
                  <th className="py-3 px-4 text-left text-sm font-medium text-muted">Hub User</th>
                  <th className="py-3 px-4 text-left text-sm font-medium text-muted">Pending</th>
                  <th className="py-3 px-4 text-left text-sm font-medium text-muted">Done</th>
                  <th className="py-3 px-4 text-left text-sm font-medium text-muted">Blocked</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {workload.map((w: any, i: number) => (
                  <tr key={i} className="hover:bg-bg-hover">
                    <td className="px-4 py-3 text-sm color-main">{w.hub_user_id?.split("-")[0] || "?"}</td>
                    <td className="px-4 py-3 text-sm text-soft">{w.pending}</td>
                    <td className="px-4 py-3 text-sm text-soft">{w.done}</td>
                    <td className="px-4 py-3 text-sm text-soft">{w.blocked}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}