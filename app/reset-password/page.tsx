"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase/client";

const INVALID_RESET_LINK_MESSAGE =
  "This reset link is invalid or has expired. Please request a new password reset link.";

export default function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [success, setSuccess] = useState(false);
  const [loadingSession, setLoadingSession] = useState(true);
  const [hasRecoverySession, setHasRecoverySession] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function prepareRecoverySession() {
      try {
        const params = new URLSearchParams(window.location.search);
        const fragment = new URLSearchParams(window.location.hash.slice(1));
        const code = params.get("code");
        // An invalid link must not fall back to another persisted login session.
        if (params.has("error") || params.has("error_code") || fragment.has("error") || fragment.has("error_code")) throw new Error("Invalid recovery link");
        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
        }
        const { data, error } = await supabase.auth.getSession();
        if (error || !data.session) throw new Error("No recovery session");
        if (mounted) setHasRecoverySession(true);
      } catch {
        if (mounted) {
          setHasRecoverySession(false);
          setMsg(INVALID_RESET_LINK_MESSAGE);
        }
      } finally {
        if (mounted) setLoadingSession(false);
      }
    }

    prepareRecoverySession();
    return () => {
      mounted = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMsg("");
    setSuccess(false);
    if (loadingSession || submitting || !hasRecoverySession) {
      setMsg(INVALID_RESET_LINK_MESSAGE);
      return;
    }

    if (password.length < 6) {
      setMsg("Choose a password with at least 6 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setMsg("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      setPassword("");
      setConfirmPassword("");
      setSuccess(true);
      setMsg("Password updated. You can now log in.");
    } catch {
      setMsg("Password could not be updated. Check your connection or request a new reset link.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="authMain">
      <form className="card authCard" onSubmit={submit}>
        <div className="sectionHeader">
          <div>
            <p className="eyebrow">Clay Performance Lab</p>
            <h2>Set a new password</h2>
          </div>
        </div>
        <p className="small muted compactCopy">
          Use the secure reset link from your email, then choose a new password for your beta account.
        </p>

        <label htmlFor="newPassword">New password</label>
        <input
          id="newPassword"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          type="password"
          autoComplete="new-password"
          disabled={loadingSession || submitting || !hasRecoverySession}
        />

        <label htmlFor="confirmPassword">Confirm new password</label>
        <input
          id="confirmPassword"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          type="password"
          autoComplete="new-password"
          disabled={loadingSession || submitting || !hasRecoverySession}
        />

        {loadingSession && <div className="notice">Checking reset link...</div>}
        {msg && <div className={success ? "success" : "error"}>{msg}</div>}

        <div className="btns stackedOnMobile">
          <button type="submit" disabled={loadingSession || submitting || !hasRecoverySession}>
            {submitting ? "Saving..." : "Save new password"}
          </button>
          <Link href="/login" className="button secondary">
            Back to login
          </Link>
        </div>
      </form>
    </main>
  );
}
