import Link from "next/link";
import { Bot, FolderKanban, Activity, ArrowUpRight, ShieldCheck, Clock } from "lucide-react";
import { getProjects, getHubOverview } from "../../lib/data";
import { ago } from "../../lib/format";

export default async function Projects({ token }: { token: string }) {
  const projectsData = await getProjects(token).catch(() => null);
  const projects: any[] = (projectsData?.accounts ?? []).flatMap((a) =>
    (a.projects ?? []).map((p) => ({ ...p, hub_user: a.id }))
  );
  const hubData = await getHubOverview(token).catch(() => null);
  const archivedPools: any[] = (hubData?.hubs ?? []).flatMap((h: any) => h.archived ?? []);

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
          ? <div className="empty-state">
              <Bot size={28} />
              <h2 className="axon-section-heading mt-2">Connect an AI account first</h2>
              <p className="text-sm text-soft">Your project pools are attached to linked AI accounts. Connect one to start creating isolated workspaces.</p>
              <Link href="/ai" className="btn-primary mt-4">Open AI Accounts <ArrowUpRight size={15} /></Link>
            </div>
          : projects.map(project => {
              const isArchive = project.is_archived || false;
              return (
                <div key={project.id} className="card">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-mono uppercase tracking-wider text-soft mb-1">{project.id}</p>
                      <h2 className="axon-section-heading mb-1">{project.name}</h2>
                      <p className="text-xs text-soft">{project.description || ""}</p>
                    </div>
                    <span className="pill">Pool</span>
                  </div>
                  <details className="axon-project-activity">
                    <summary><Activity size={14} />Recent activity <span>{project.recent?.length ?? 0}</span></summary>
                    {project.recent?.map((activity: any, i: number) => (
                      <div key={i} className="flex items-center gap-2 text-xs text-soft">
                        <Clock size={12} /> {ago(activity.at)}
                      </div>
                    ))}
                  </details>
                </div>
              );
            })}

        <section className="axon-archived-section">
          <header>
            <div>
              <p className="axon-eyebrow">Recoverable storage</p>
              <h2>Archived pools</h2>
              <p>Archived pools keep their memories and activity. Restore one whenever you need it again.</p>
            </div>
          </header>
          {archivedPools.length > 0 ? (
            archivedPools.map((archive: any, i: number) => (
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