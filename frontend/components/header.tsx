"use client";

import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";

interface HeaderProps {
  onToggleHistory: () => void;
  onRefreshCache: () => void;
  onGoHome?: () => void;
  onToggleSaved?: () => void;
}

export function Header({ onToggleHistory, onRefreshCache, onGoHome, onToggleSaved }: HeaderProps) {
  const router = useRouter();
  const { user, loading, signOut } = useAuth();

  return (
    <header className="mb-10 flex items-center justify-between">
      <button
        onClick={onGoHome}
        className="flex cursor-pointer items-center gap-3.5 rounded-xl px-1 py-1 transition-opacity hover:opacity-80"
      >
        <img src="/mlake.png" alt="M Lake" className="h-10 w-10 rounded-xl shadow-sm" />
        <div className="text-left">
          <h1 className="text-xl font-bold tracking-tight text-white drop-shadow-sm">
            M Lake
          </h1>
          <p className="text-[12px] text-white/60">
            Query your data in plain English
          </p>
        </div>
      </button>
      <div className="flex items-center gap-1.5">
        {user && (
          <>
            <button
              onClick={() => router.push("/dashboard")}
              title="Executive Dashboard"
              className="cursor-pointer rounded-lg px-3 py-2 text-[13px] font-medium text-white/70 transition-all hover:bg-white/10 hover:text-white"
            >
              <span className="flex items-center gap-1.5">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="7" height="7" />
                  <rect x="14" y="3" width="7" height="7" />
                  <rect x="14" y="14" width="7" height="7" />
                  <rect x="3" y="14" width="7" height="7" />
                </svg>
                Dashboard
              </span>
            </button>
            {onToggleSaved && (
              <button
                onClick={onToggleSaved}
                title="Saved queries"
                className="cursor-pointer rounded-lg px-3 py-2 text-[13px] font-medium text-white/70 transition-all hover:bg-white/10 hover:text-white"
              >
                <span className="flex items-center gap-1.5">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                  </svg>
                  Saved
                </span>
              </button>
            )}
            <button
              onClick={onToggleHistory}
              title="Query history"
              className="cursor-pointer rounded-lg px-3 py-2 text-[13px] font-medium text-white/70 transition-all hover:bg-white/10 hover:text-white"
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
              className="cursor-pointer rounded-lg px-3 py-2 text-[13px] font-medium text-white/70 transition-all hover:bg-white/10 hover:text-white"
            >
              <span className="flex items-center gap-1.5">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2" />
                </svg>
                Refresh
              </span>
            </button>
            <div className="mx-1.5 h-5 w-px bg-white/20" />
          </>
        )}
        {!loading && user && (
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20 text-[11px] font-bold text-white backdrop-blur-sm">
              {(user.email || user.username).charAt(0).toUpperCase()}
            </div>
            <button
              onClick={signOut}
              className="cursor-pointer rounded-lg px-3 py-2 text-[13px] font-medium text-white/70 transition-all hover:bg-red-500/20 hover:text-red-300"
            >
              Sign Out
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
