"use client";

import { useAuth } from "@/components/auth-provider";

interface HeaderProps {
  onToggleHistory: () => void;
  onRefreshCache: () => void;
}

export function Header({ onToggleHistory, onRefreshCache }: HeaderProps) {
  const { user, loading, signIn, signOut } = useAuth();

  return (
    <header className="mb-8 flex items-start justify-between">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-heading">
          MLC Data Lake
        </h1>
        <p className="mt-1 text-sm text-muted">
          Query your data in plain English
        </p>
      </div>
      <div className="flex items-center gap-2">
        {user && (
          <>
            <button
              onClick={onToggleHistory}
              title="Query history"
              className="cursor-pointer rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted shadow-sm transition-all hover:border-blue-4 hover:text-accent"
            >
              History
            </button>
            <button
              onClick={onRefreshCache}
              title="Refresh schema cache"
              className="cursor-pointer rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted shadow-sm transition-all hover:border-blue-4 hover:text-accent"
            >
              Refresh Cache
            </button>
          </>
        )}
        {!loading && (
          user ? (
            <button
              onClick={signOut}
              title={`Signed in as ${user.email || user.username}`}
              className="cursor-pointer rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted shadow-sm transition-all hover:border-red-400 hover:text-red-400"
            >
              Sign Out
            </button>
          ) : (
            <button
              onClick={signIn}
              className="cursor-pointer rounded-md border border-blue-500 bg-blue-500 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition-all hover:bg-blue-600"
            >
              Sign In
            </button>
          )
        )}
      </div>
    </header>
  );
}
