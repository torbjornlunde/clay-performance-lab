"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase/client";

// INITIAL_SESSION provides the cached identity even before a network read.
// Unmount all list/editor state when credentials change in another tab.
export default function ScoreSheetAccount({ children }: { children: (owner: string) => ReactNode }) {
  const [owner, setOwner] = useState<string | null>();
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setOwner(session?.user.id || null);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  if (owner === undefined) return <main><p role="status">Loading score sheets…</p></main>;
  if (!owner) return <main><Link href="/login">Sign in to open score sheets</Link></main>;
  return children(owner);
}
