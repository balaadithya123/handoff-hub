"use client";

import { useState } from "react";
import Link from "next/link";
import { Search, LayoutGrid, Folder, Bot, Plug } from "lucide-react";

interface NavItem {
  id: string;
  label: string;
  href: string;
  Icon: typeof LayoutGrid;
}

const NAV: NavItem[] = [
  { id: "overview", label: "Overview", href: "/overview", Icon: LayoutGrid },
  { id: "projects", label: "Projects", href: "/projects", Icon: Folder },
  { id: "ai-accounts", label: "AI Accounts", href: "/ai", Icon: Bot },
  { id: "integrations", label: "Integrations", href: "/integrations", Icon: Plug },
];

export type Tab = "overview" | "integrations" | "projects" | "files" | "ai" | "tools" | "activity";

export default function Shell({ email, name, tab, title, sub, notice, children }: {
  email?: string;
  name?: string;
  tab?: Tab | string;
  title: string;
  sub?: string;
  notice?: { kind: "error" | "ok"; text: string } | string | null;
  children: React.ReactNode;
}) {
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  return (
    <div className="min-h-screen min-w-0">
      {/* Topbar */}
      <header className="axon-topbar sticky top-0 z-40 flex h-[64px] items-center gap-4 border-b border-subtle px-4 backdrop-blur-xl md:px-8" style={{ background: "var(--bg-primary)" }}>
        <div className="flex items-center gap-2 md:hidden">
          <Logo size={24} /> <span className="text-sm font-semibold">Axon</span>
        </div>
        <div className="hidden min-w-0 md:block">
          <p className="truncate text-[13px] font-medium text-main">{title}</p>
          <p className="mt-0.5 truncate text-[12px] text-soft">{sub}</p>
        </div>
        <button type="button" className="hidden h-9 w-full max-w-[420px] items-center gap-2 rounded-md border border-subtle bg-bg-secondary px-4 text-xs text-soft hover:border-medium hover:text-main sm:flex">
          <Search className="h-3.5 w-3.5" /> Search workspace <kbd className="ml-5 rounded border border-subtle px-1.5 py-0.5 font-mono text-[11px] text-soft">⌘ K</kbd>
        </button>
        <div className="relative ml-auto">
          <button type="button" onClick={() => setUserMenuOpen(v => !v)} aria-expanded={userMenuOpen}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-subtle bg-bg-subtle text-xs font-semibold text-main hover:bg-bg-hover">
            {name ? name[0].toUpperCase() : "U"}
          </button>
          {userMenuOpen && <div className="absolute right-0 mt-2 w-60 rounded-md border border-subtle bg-bg-card p-2 shadow-2xl">
            <div className="px-2 py-2">
              <p className="truncate text-xs font-medium text-main">{name || "User"}</p>
              <p className="mt-1 truncate text-[12px] text-soft">{email || "email@example.com"}</p>
            </div>
            <div className="my-1 border-t border-subtle" />
            <SignOut className="w-4 h-4 text-soft" />
          </div>}
        </div>
      </header>

      {/* Main Content Area */}
      <main className="min-h-screen px-4 pb-[max(env(safe-area-inset-bottom),4px)] pt-4 md:px-8" style={{ background: "var(--bg-primary)" }}>
        {children}
      </main>

      {/* Mobile Nav */}
      <nav className="axon-mobile-nav fixed inset-x-0 bottom-0 z-50 grid grid-cols-4 border-t border-subtle px-1 pb-[max(env(safe-area-inset-bottom),4px)] pt-1 backdrop-blur-xl md:hidden" style={{ background: "var(--bg-primary)" }}>
        {NAV.map(item => {
          const active = tab === item.id;
          const Icon = item.Icon;
          return (
            <Link key={item.id} href={item.href} aria-current={active ? "page" : undefined}
              className={`flex min-w-0 flex-col items-center gap-1 rounded-md py-2 text-[10px] ${active ? "text-main" : "text-soft"}`}>
              <Icon className="h-[17px] w-[17px]" /><span className="max-w-full truncate">{item.label.split(" ")[0]}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

const Logo = ({ size = 24 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 3L21 19H3L12 3Z" fill="currentColor" />
  </svg>
);

const SignOut = ({ className }: { className?: string }) => {
  return (
    <button type="button" className={className} aria-label="Sign out">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>
      </svg>
    </button>
  );
};