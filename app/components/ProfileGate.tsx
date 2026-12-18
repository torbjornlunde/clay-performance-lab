"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { canManageBetaAccess, type UserAccessProfile } from "@/lib/access";
import { isShooterProfileComplete, type ShooterProfile } from "@/lib/profile";
import { offlineOwner, persistedSheet, rememberSheet, sheetMarker } from "@/lib/scoreSheets/offlineReopen";
import { OfflineSheetOwner } from "./scoreSheets/ScoreSheetAccount";
import { supabase } from "@/lib/supabase/client";

const ONBOARDING_PROFILE_PATH = "/onboarding/profile";
const BETA_ACCESS_PATH = "/beta/access";
const BETA_ADMIN_PATH = "/beta/admin";
const COMPLETE_PROFILE_PATH = "/complete-profile";

function isPublicPath(pathname: string) {
  return pathname === "/" || pathname === "/login" || pathname === "/join-beta";
}

function isBetaBlockedPath(pathname: string) {
  return pathname === BETA_ACCESS_PATH;
}

export default function ProfileGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [ready, setReady] = useState(isPublicPath(pathname));

  const [local, setLocal] = useState<{ path: string; owner: string } | null>(null);
  const [interrupted, setInterrupted] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    const currentPath = pathname;
    const sheet = persistedSheet(currentPath);
    let checking = false;
    let waiting = false;
    let reopened = false;
    setLocal(null);
    setInterrupted(false);

    if (isPublicPath(currentPath)) {
      rememberSheet(null);
      setReady(true);
      return () => {
        active = false;
      };
    }

    async function checkProfile() {
      if (!reopened) setReady(false);
      if (sheet && !navigator.onLine) {
        const { data } = await supabase.auth.getSession();
        const owner = await offlineOwner(currentPath, data.session);
        if (!active) return;
        if (!navigator.onLine) {
          waiting = true;
          if (owner) {
            reopened = true;
            setLocal({ path: currentPath, owner });
            setReady(true);
          } else {
            setInterrupted(true);
          }
          return;
        }
      }

      if (sheet) rememberSheet(null);
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (!active) return;

      if (userError || !userData.user) {
        router.replace("/login");
        setReady(false);
        return;
      }

      await supabase.rpc("sync_my_access_profile");
      const { data: accessProfile, error: accessError } = await supabase
        .from("user_access_profiles")
        .select("user_id,email,full_name,access_status,system_role,account_type,created_at,updated_at,approved_at,approved_by")
        .eq("user_id", userData.user.id)
        .maybeSingle<UserAccessProfile>();

      if (!active) return;

      if (accessError) {
        if (!isBetaBlockedPath(currentPath)) {
          router.replace(BETA_ACCESS_PATH);
          setReady(false);
          return;
        }
        setReady(true);
        return;
      }

      const hasFullName = Boolean(accessProfile?.full_name?.trim());
      const managesBetaAccess = canManageBetaAccess(accessProfile);

      if (!hasFullName && !managesBetaAccess) {
        if (currentPath !== COMPLETE_PROFILE_PATH) {
          router.replace(COMPLETE_PROFILE_PATH);
          setReady(false);
          return;
        }
        setReady(true);
        return;
      }

      if (currentPath === COMPLETE_PROFILE_PATH) {
        router.replace(accessProfile?.access_status === "approved" ? "/dashboard" : BETA_ACCESS_PATH);
        setReady(false);
        return;
      }

      if (accessProfile?.access_status !== "approved") {
        rememberSheet(null);
        if (!isBetaBlockedPath(currentPath)) {
          router.replace(BETA_ACCESS_PATH);
          setReady(false);
          return;
        }
        setReady(true);
        return;
      }

      if (isBetaBlockedPath(currentPath)) {
        router.replace("/dashboard");
        setReady(false);
        return;
      }

      if (currentPath === BETA_ADMIN_PATH || currentPath === "/admin/users") {
        if (!canManageBetaAccess(accessProfile)) {
          router.replace("/dashboard");
          setReady(false);
          return;
        }
        setReady(true);
        return;
      }

      const { data, error: profileError } = await supabase
        .from("shooter_profiles")
        .select("shooter_name,first_name,last_name,country,my_disciplines")
        .eq("user_id", userData.user.id)
        .maybeSingle<Pick<ShooterProfile, "shooter_name" | "first_name" | "last_name" | "country" | "my_disciplines">>();

      if (!active) return;

      if (profileError || !isShooterProfileComplete(data)) {
        if (currentPath !== ONBOARDING_PROFILE_PATH) {
          router.replace(ONBOARDING_PROFILE_PATH);
          setReady(false);
          return;
        }
        setReady(true);
        return;
      }

      if (currentPath === ONBOARDING_PROFILE_PATH) {
        router.replace("/dashboard");
        setReady(false);
        return;
      }

      if (sheet) {
        try {
          const { data } = await supabase.auth.getSession();
          const marker = data.session?.user.id === userData.user.id ? await sheetMarker(currentPath, data.session) : null;
          if (!active) return;
          rememberSheet(marker);
          if (marker && navigator.serviceWorker && navigator.onLine) {
            // Next.js client navigation skips the service worker's document handler.
            // Never wait for installation or caching before showing the scores.
            void navigator.serviceWorker.ready.then(registration => {
              if (active && navigator.onLine) {
                registration.active?.postMessage({ type: "prepare-score-sheet", path: currentPath });
              }
            }).catch(() => {});
          }
        } catch { /* An unavailable marker must not block verified online use. */ }
      }
      if (!active) return;
      setLocal(null);
      setReady(true);
    }

    async function verify() {
      if (checking || !active) return;
      checking = true;
      waiting = false;
      setInterrupted(false);
      try {
        await checkProfile();
      } catch {
        if (active) {
          setReady(false);
          setInterrupted(true);
          waiting = true;
        }
      } finally {
        checking = false;
      }
    }
    const reconnect = () => { if (waiting) void verify(); };
    window.addEventListener("online", reconnect);
    void verify();

    return () => {
      active = false;
      window.removeEventListener("online", reconnect);
    };
  }, [pathname, router, retry]);

  if (interrupted && !isPublicPath(pathname)) {
    return <main><div className="card">
      <p role="alert">Reconnect to verify your account and open this page.</p>
      <button type="button" onClick={() => setRetry(value => value + 1)}>Try again</button>
    </div></main>;
  }

  if ((!ready || (local && local.path !== pathname)) && !isPublicPath(pathname)) {
    return (
      <main>
        <div className="card">
          <p>Loading profile...</p>
        </div>
      </main>
    );
  }

  return <OfflineSheetOwner.Provider value={local?.owner ?? null}>{children}</OfflineSheetOwner.Provider>;
}
