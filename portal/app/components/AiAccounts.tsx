import { Plus } from "lucide-react";

export default async function AiAccounts({ token }: { token: string }) {
  return (
    <section className="axon-page space-y-6">
      <div>
        <p className="eyebrow">AI Accounts</p>
        <h2 className="axon-section-heading">Connected Accounts</h2>
        <p className="text-sm text-soft mb-6">
          Manage your connected AI accounts and their capabilities.
        </p>
      </div>

      {/* Connect AI Account CTA */}
      <div className="mt-6">
        <LinkBtn href="/ai" className="btn-primary">
          <Plus size={14} /> Connect AI Account
        </LinkBtn>
      </div>

      {/* AI Accounts Grid */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {/* Placeholder account cards */}
        <div className="card p-6 text-center">
          <svg width="40" height="40" className="mx-auto mb-3 text-soft" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
            <circle cx="8.5" cy="8.5" r="1.5"/>
            <circle cx="15.5" cy="15.5" r="1.5"/>
          </svg>
          <p className="text-soft mb-2">No accounts connected</p>
          <p className="text-xs text-muted">Connect an AI account to get started</p>
        </div>
      </section>
    </section>
  );
}

/* Link button component */
const LinkBtn = ({
  href,
  children,
  className,
}: {
  href: string;
  children: React.ReactNode;
  className?: string;
}) => {
  return (
    <a href={href} className={`btn-primary ${className || ""}`}>
      {children}
    </a>
  );
};