import Link from "next/link";
import { Bot, FolderKanban, Activity, ArrowRight, Clock3, ChevronRight, Plus, Compass, Plug } from "lucide-react";
import { getAiApps, getProjects, getHubOverview } from "../../lib/data";
import { ago } from "../../lib/format";
import ActivityLog from "./ActivityLog";

export default async function Overview({ token, connected, name }: { token: string; connected: number; name: string }) {
  const [aiData, projectsData, hubData] = await Promise.all([
    getAiApps(token).catch(() => null), getProjects(token).catch(() => null), getHubOverview(token).catch(() => null),
  ]);
  const checks = (hubData?.hubs ?? []).flatMap(h => h.health ?? []).filter(c => c.at).sort((a,b) => String(b.at).localeCompare(String(a.at)));
  const lastCheck = checks[0];
  const issues = lastCheck?.anomalies?.length ?? 0;
  const accounts = aiData?.accounts ?? [];
  const projects = (projectsData?.accounts ?? []).flatMap(a => a.projects ?? []);
  const clientCount = accounts.reduce((n,a) => n + (a.clients?.length ?? 0), 0);
  const projectRows = projects.slice(0, 3);
  const metrics = [
    { label: "Projects", value: projects.length, Icon: FolderKanban, href: "/projects" },
    { label: "Integrations", value: connected, Icon: Plug, href: "/integrations" },
    { label: "AI Accounts", value: accounts.length, Icon: Bot, href: "/ai" },
  ];
  const healthLabel = !lastCheck ? "Status unavailable" : issues ? "Attention needed" : "All systems operational";
  return (
    <div className="space-y-6">
      <section className="page-heading">
        <div>
          <p className="eyebrow">Workspace</p>
          <h1 className="mt-1">{name}</h1>
          <p className="max-w-[470px] text-dim">Your AI workspace is ready. Build, automate and collaborate with the power of Axon.</p>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {metrics.map(({label,value,Icon,href}) => (
          <Link key={label} href={href} className="card flex items-center gap-3 hover:border-[var(--border-bright)]">
            <Icon className="h-5 w-5 shrink-0 text-soft"/>
            <div className="min-w-0 flex-1">
              <p className="text-[20px] font-semibold font-mono tabular-nums color-main">{value}</p>
              <p className="text-xs text-soft">{label}</p>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-soft"/>
          </Link>))}
      </section>

      <section className="my-6">
        <p className="eyebrow">Status</p>
        <h2 className="axon-section-heading mt-1">{lastCheck && !issues ? "Axon is operational" : "Workspace status"}</h2>
        <p className="text-sm text-soft">{healthLabel}{lastCheck?.at ? " · Checked " + ago(lastCheck.at) : ""}</p>
      </section>

      <section className="space-y-6">
        <ActivityLog token={token} limit={30} />
      </section>
    </div>
  );
}