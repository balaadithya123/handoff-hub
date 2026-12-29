import Link from "next/link";
import { Bot, FolderKanban, Activity, ArrowUpRight, ShieldCheck, Clock } from "lucide-react";
import { getProjects, getHubOverview } from "../../lib/data";
import { ago } from "../../lib/format";

export default async function Projects({ token }: { token: string }) {
  const projectsData = await getProjects(token).catch(() => ({ accounts: [] }));
  const projects = projectsData.accounts ?? [];
  const hubData = await getHubOverview(token).catch(() => ({ hubs: [] }));
  const totalMemories = projects.reduce((sum, project) => sum + (project.counts?.memories ?? 0), 0);
  const totalTasks = projects.reduce((sum, project) => sum + (project.counts?.tasks ?? 0), 0);
  const totalBlockers = projects.reduce((sum, project) => sum + (project.counts?.blockers ?? 0), 0);
  const totalConcurrent = projects.reduce((sum, project) => sum + (project.counts?.active ?? 0), 0);

  return (
    <div className="axon-page axon-projects">
      <section className="axon-page-heading">
        <div>
          <p className="axon-eyebrow">Workspace / Projects</p>
          <h1>Projects &amp; Pools</h1>
          <p>Organise work into separate pools. Archive from a project card; permanently delete from Archived Pools.</p>
        </div>
      </section>

      <section className="space-y-7">
        {projects.length === 0
          ? <div>
              <Bot size={28} />
              <h2>Connect an AI account first</h2>
              <p>Your project pools are attached to linked AI accounts. Connect one to start creating isolated workspaces.</p>
              <Link href="/ai" className="inline-flex items-center gap-1 text-[11px] text-zinc-200 mt-3">Open AI Accounts <ArrowUpRight size={15} /></Link>
            </div>
          : projects.map(project => {
              const isArchive = project.is_archived || false;
              return (
                <div key={project.id} className="border-y border-white/[.05] last:border-0">
                  <div className="flex items-center justify-between px-1 py-2">
                    <div>
                      <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1">{project.id}</p>
                      <h2 className="text-lg font-semibold text-zinc-100">{project.name}</h2>
                      <p className="text-[11px] text-zinc-500">{project.description || ""}</p>
                    </div>
                    <PortalSwitch hubUser={project.hub_user} project={project.id} label="Set as feed" ghost />
                  </div>
                  <details className="axon-project-activity">
                    <summary><Activity size={14} />Recent activity <span>{project.recent?.length ?? 0}</span></summary>
                    {project.recent?.map((activity: any, i: number) => (
                      <div key={i} className="flex items-center gap-2 text-xs text-zinc-500">
                        <Clock size={12} /> {ago(activity.at)}
                      </div>
                    ))}
                  </details>
                </div>
              );
            })}
        {projects.length === 0 && <p className="text-xs text-zinc-500 mt-3">No projects found. Create one to get started.</p>}

        <section className="axon-archived-section">
          <header>
            <div>
              <p className="axon-eyebrow">Recoverable storage</p>
              <h2>Archived pools</h2>
              <p>Archived pools keep their memories and activity. Restore one whenever you need it again.</p>
            </div>
          </header>
          {hubData.hubs?.flatMap((h: any) => h.archived ?? []).length > 0 ? (
            hubData.hubs?.flatMap((h: any) => h.archived ?? []).map((archive: any, i: number) => (
              <div key={i} className="px-1 py-2 border-y border-white/[.05] last:border-0">
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span>{archive.name || "Unnamed"}</span>
                  <small>{archive.age || ""}</small>
                </div>
              </div>
            ))
          ) : (
            <p className="text-xs text-zinc-500">No archived pools</p>
          )}
        </section>
      </section>
    </div>
  );
}