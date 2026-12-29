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

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {metrics.map(({label,value,Icon,href}) => (
          <Link key={label} href={href} className="card">
            <div className="pill ok h-6 w-6 shrink-0 rounded-full"></div>
            <Icon className="h-6 w-6 color-main"/>
            <div className="min-w-0">
              <p className="text-[15px] font-semibold color-main">{value}</p>
              <p className="text-xs text-soft">{label}</p>
            </div>
            <ChevronRight className="h-4 w-4 text-soft"/>
          </Link>))}
      </section>

      <section className="my-8 page-heading">
        <div>
          <p className="eyebrow">Status</p>
          <h1>{lastCheck && !issues ? "Axon is operational" : "Workspace status"}</h1>
          <p>{healthLabel}{lastCheck?.at ? " · Checked " + ago(lastCheck.at) : ""}</p>
        </div>
      </section>

      <section className="space-y-6">
        <ActivityLog token={token} limit={30} />
      </section>
    </div>
  );
}