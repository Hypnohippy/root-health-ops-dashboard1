"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export default function RedeemCapability() {
  const router = useRouter();
  const [message, setMessage] = useState("Checking your secure presentation link…");
  const attempt = useRef<{ token: string; kind: string; promise?: Promise<{ ok: boolean; deliveryId?: string; error?: string }> } | null>(null);
  useEffect(() => {
    if (!attempt.current) {
      const fragment = new URLSearchParams(window.location.hash.slice(1));
      const token = fragment.get("token");
      const kind = fragment.get("kind");
      window.history.replaceState(null, "", window.location.pathname);
      if (!token || (kind !== "presenter" && kind !== "audience")) { queueMicrotask(() => setMessage("This presentation link is incomplete or expired.")); return; }
      attempt.current = { token, kind };
    }
    const current = attempt.current;
    if (!current) return;
    let active = true;
    if (!current.promise) current.promise = fetch("/api/external-presentations/redeem", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", cache: "no-store", body: JSON.stringify({ token: current.token, kind: current.kind }) })
      .then(async response => { const payload = await response.json().catch(() => ({})); return response.ok ? { ok: true, deliveryId: payload.deliveryId } : { ok: false, error: payload.error || "This presentation link is invalid or expired." }; })
      .catch(() => ({ ok: false, error: "The secure presentation link could not be verified. Try opening it again." }));
    void current.promise.then(result => {
      if (!active) return;
      if (!result.ok || !result.deliveryId) { setMessage(result.error || "This presentation link is invalid or expired."); return; }
      router.replace(`/external-presentations/${encodeURIComponent(result.deliveryId)}/${current.kind === "presenter" ? "presenter" : "audience"}`);
    });
    return () => { active = false; };
  }, [router]);
  return <main className="grid min-h-screen place-items-center bg-slate-950 p-6 text-center text-slate-100"><div><p role="status">{message}</p><meta name="referrer" content="no-referrer" /></div></main>;
}
