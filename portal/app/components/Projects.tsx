import Link from "next/link";
import { Bot, Activity, Clock, ArrowUpRight } from "lucide-react";

export default async function Projects({ token }: { token: string }) {
  // Mock projects data
  const projects = [
    {
      id: "proj-001",
      name: "Analytics Dashboard",
      description: "Real-time data visualization platform",
      is_archived: false,
      recent: [
        { at: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString() },
        { at: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString() },
      ],
    },
    {
      id: "proj-002",
      name: "AI Model Trainer",
      description: "Train and evaluate machine learning models",
      is_archived: true,
      recent: [
        { at: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString() },
      ],
    },
  ];

  return (
    <section className="axon-page space-y-6">
      {/* Projects Grid */}
      <section>
        {projects.length === 0 ? (
          <div className="empty-state">
            <Bot size={32} className="mx-auto mb-4" />
            <h2 className="axon-section-heading mt-2">Connect an AI account first</h2>
            <p className="text-sm text-soft">
              Your project pools are attached to linked AI accounts. Connect one to start creating isolated workspaces.
            </p>
            <Link href="/ai" className="btn-primary mt-4 inline-flex items-center gap-1.5">Open AI Accounts <ArrowUpRight size={15} /></Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {projects.map((project) => (
              <div
                key={project.id}
                className="card"
              >
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-mono uppercase tracking-soft text-soft mb-1">
                      {project.id}
                    </p>
                    <h2 className="axon-section-heading mb-1">
                      {project.name}
                    </h2>
                    <p className="text-sm text-soft">
                      {project.description || ""}
                    </p>
                  </div>
                  <span className="pill">Pool</span>
                </div>
                <details className="axon-project-activity">
                  <summary>
                    <Activity size={14} /> Recent activity <span>
                      {project.recent?.length ?? 0}
                    </span>
                  </summary>
                  {project.recent?.map((activity: any, i: number) => (
                    <div key={i} className="flex items-center gap-2 text-xs text-soft">
                      <Clock size={12} /> {new Date(activity.at).toLocaleDateString()}
                    </div>
                  ))}
                </details>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Archived Projects Section */}
      <section className="axon-archived-section">
        <header className="flex items-center justify-between">
          <span className="text-xs font-medium text-soft">Archived</span>
          <span className="text-xs text-muted">View archived projects</span>
        </header>
        {/* Archived projects would go here */}
      </section>
    </section>
  );
}