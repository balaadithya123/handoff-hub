import Link from "next/link";
import { Bot, FolderKanban, Activity, ArrowRight, Plus } from "lucide-react";
import { getAiApps } from "../../lib/data";

export default async function AiAccounts({ token }: { token: string }) {
  const aiData = await getAiApps(token).catch(() => ({ accounts: [] }));
  const accounts = aiData?.accounts ?? [];

  return (
    <div className="space-y-6">
      <section className="page-heading">
        <div>
          <p className="eyebrow">Workspace / AI Accounts</p>
          <h1>AI Accounts</h1>
          <p>Manage the AI clients connected to your Axon workspace and control how they access your shared context.</p>
        </div>
      </section>

      <section className="space-y-6">
        {accounts.length === 0
          ? <div className="empty-state">
              <Bot size={48} />
              <p>No AI accounts connected</p>
              <p>Connect an AI account to enable shared context and handoffs.</p>
            </div>
          : accounts.map((account: any, i: number) => {
              const clientCount = account.clients?.reduce((n: number, c: any) => n + (c.connected ?? 0), 0) ?? 0;
              return (
                <div key={i} className="card">
                  <div className="flex items-center justify-between pb-2 border-b">
                    <div className="flex items-center gap-3">
                      <Bot size={24} className="text-dim" />
                      <div>
                        <p className="font-medium color-main">{account.name || "Unnamed"}</p>
                        <p className="text-xs text-soft">Connected since {account.connected_at ? new Date(account.connected_at).toLocaleDateString() : "unknown"}</p>
                      </div>
                    </div>
                    <span className="badge">Connected: {clientCount}</span>
                  </div>
                  <p className="text-xs text-soft mt-1">Manages {account.contexts?.length || 0} context items across {account.projects?.length || 0} projects</p>
                </div>
              );
            })}

        <div className="mt-8">
          <Link href="/integrations" className="btn-primary">
            <Plus size={14} /> Add Integration
          </Link>
        </div>
      </section>
    </div>
  );
}