"use client";

import { useAuth } from "@/components/auth-provider";

interface HeaderProps {
  onToggleHistory: () => void;
  onRefreshCache: () => void;
}

export function Header({ onToggleHistory, onRefreshCache }: HeaderProps) {
  const { user, loading, signIn, signOut } = useAuth();

  return (
    <header className="mb-10 flex items-center justify-between">
      <div className="flex items-center gap-3.5">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-7 to-sea-8 shadow-sm">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
            <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
            <line x1="12" y1="22.08" x2="12" y2="12" />
          </svg>
        </div>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-heading">
            Data Lake
          </h1>
          <p className="text-[12px] text-dimmer">
            Query your data in plain English
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        {user && (
          <>
            <button
              onClick={onToggleHistory}
              title="Query history"
              className="cursor-pointer rounded-lg px-3 py-2 text-[13px] font-medium text-muted transition-all hover:bg-blue-0 hover:text-accent"
            >
              <span className="flex items-center gap-1.5">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <polyline points="12 6 12 12 16 14" />
                </svg>
                History
              </span>
            </button>
            <button
              onClick={onRefreshCache}
              title="Refresh schema cache"
              className="cursor-pointer rounded-lg px-3 py-2 text-[13px] font-medium text-muted transition-all hover:bg-blue-0 hover:text-accent"
            >
              <span className="flex items-center gap-1.5">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2" />
                </svg>
                Refresh
              </span>
            </button>
            <div className="mx-1.5 h-5 w-px bg-border" />
          </>
        )}
        {!loading && (
          user ? (
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-0 text-[11px] font-bold text-accent">
                {(user.email || user.username).charAt(0).toUpperCase()}
              </div>
              <button
                onClick={signOut}
                className="cursor-pointer rounded-lg px-3 py-2 text-[13px] font-medium text-muted transition-all hover:bg-error-bg hover:text-error"
              >
                Sign Out
              </button>
            </div>
          ) : (
            <button
              onClick={signIn}
              className="cursor-pointer rounded-lg bg-accent px-4 py-2 text-[13px] font-semibold text-white shadow-sm transition-all hover:bg-accent-hover hover:shadow-md"
            >
              Sign In
            </button>
          )
        )}
      </div>
    </header>
  );
}
