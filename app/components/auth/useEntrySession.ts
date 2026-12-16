"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";

type EntrySessionState = "checking" | "authenticated" | "unauthenticated";

export function useEntrySession(): EntrySessionState {
  const [state, setState] = useState<EntrySessionState>("checking");

  useEffect(() => {
    let active = true;
    let revision = 0;

    async function resolvePersistedSession() {
      const requestedRevision = revision;
      try {
        const { data, error } = await supabase.auth.getSession();
        if (!active) return;
        if (requestedRevision !== revision) return;
        setState(!error && data.session?.user ? "authenticated" : "unauthenticated");
      } catch {
        if (active && requestedRevision === revision) setState("unauthenticated");
      }
    }

    resolvePersistedSession();

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      revision += 1;
      setState(session?.user ? "authenticated" : "unauthenticated");
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  return state;
}
