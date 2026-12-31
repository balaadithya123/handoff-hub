"use client";

import { useState, useEffect } from "react";

export default function Overview({ token, connected, name }: { token: string; connected: number | boolean; name?: string }) {
  const [lastCheck, setLastCheck] = useState<any>(null);
  const [issues, setIssues] = useState<boolean>(false);

  useEffect(() => {
    // Simulated health check - in production this would call an API
    setLastCheck({
      at: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
      issues: false,
    });
  }, [token]);

  const metrics = [
    { label: "Memory Count", value: "47", Icon: ({ className }: { className?: string }) => <svg className={className} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2v20M8 12h8"/></svg> },
    { label: "Decision Count", value: "12", Icon: ({ className }: { className?: string }) => <svg className={className} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2V5"/><path d="M19 5v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5"/><path d="M8 12H5a2 2 0 0 0-2 2v5"/><path d="M19 12H23a2 2 0 0 0 2-2v-5"/></svg> },
    { label: "Active Tasks", value: "8", Icon: ({ className }: { className?: string }) => <svg className={className} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="1" y="3" width="15" height="13"/><path d="M3 9l9 6l9-6"/></svg> },
  ];

  return (
    <section className="axon-page space-y-6">
      {/* Health Section */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 md:grid-cols-2">
        {metrics.map(({ label, value, Icon }, i) => (
          <div key={i} className="card flex flex-col items-center gap-3 py-4">
            <Icon className="h-5 w-5 text-soft mb-2" />
            <div className="flex flex-col items-center gap-1">
              <p className="text-[20px] font-semibold font-mono tabular-nums color-main">{value}</p>
              <p className="text-xs text-soft">{label}</p>
            </div>
          </div>
        ))}
      </section>

      {/* Status Section */}
      <section className="my-6">
        <p className="eyebrow">Status</p>
        <h2 className="axon-section-heading mt-1">
          {lastCheck && !issues ? "Axon is operational" : "Workspace status"}
        </h2>
        <p className="text-sm text-soft">
          {lastCheck?.at ? "Last checked " + new Date(lastCheck.at).toLocaleTimeString() : ""}
        </p>
      </section>

      {/* Recent Activity / Quick Actions */}
      <section className="space-y-6">
        {/* Quick Stats or recent items would go here */}
      </section>
    </section>
  );
}