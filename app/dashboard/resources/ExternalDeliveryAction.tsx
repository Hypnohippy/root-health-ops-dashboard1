"use client";

import { useEffect, useState } from "react";

type Prepared = { deliveryId: string; expiresAt: string; presenterEmail: string; presenterLink: string; audienceLink: string; emailDelivery: "not_configured" };
type ActiveDelivery = { id: string; expires_at: string; presenter_email: string; created_at: string };

export default function ExternalDeliveryAction({ resourceId }: { resourceId: string }) {
  const [email, setEmail] = useState("");
  const [days, setDays] = useState(7);
  const [approved, setApproved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [delivery, setDelivery] = useState<Prepared | null>(null);
  const [activeDelivery, setActiveDelivery] = useState<ActiveDelivery | null>(null);
  const [organisationId, setOrganisationId] = useState("");
  useEffect(() => {
    const selected = new URLSearchParams(window.location.search).get("organisationId") || "";
    setOrganisationId(selected);
    if (!selected) return;
    void fetch(`/api/external-presentations?organisationId=${encodeURIComponent(selected)}&resourceId=${encodeURIComponent(resourceId)}`, { credentials: "same-origin", cache: "no-store" })
      .then(async response => ({ response, payload: await response.json().catch(() => ({})) }))
      .then(({ response, payload }) => { if (response.ok && payload.delivery) setActiveDelivery(payload.delivery); })
      .catch(() => undefined);
  }, [resourceId]);

  async function prepare() {
    setBusy(true); setMessage(""); setDelivery(null);
    try {
      const response = await fetch("/api/external-presentations/prepare", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", cache: "no-store", body: JSON.stringify({ resourceId, organisationId, presenterEmail: email, expiresInDays: days, approvedForExternalDelivery: approved }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.delivery) throw new Error(result.error || "External delivery could not be prepared.");
      setDelivery(result.delivery); setActiveDelivery({ id: result.delivery.deliveryId, expires_at: result.delivery.expiresAt, presenter_email: result.delivery.presenterEmail, created_at: new Date().toISOString() }); setMessage("The presenter link is ready. No email has been sent.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "External delivery could not be prepared."); }
    finally { setBusy(false); }
  }

  async function copy(text: string, label: string) {
    try { await navigator.clipboard.writeText(text); setMessage(`${label} copied. Treat it as a private access link.`); }
    catch { setMessage("Clipboard access is unavailable. Copy the link using your browser’s secure copy control."); }
  }

  async function revoke() {
    if (!delivery || !window.confirm("Revoke this presentation and disable its presenter, audience and artwork access?")) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/external-presentations/${encodeURIComponent(delivery.deliveryId)}?organisationId=${encodeURIComponent(organisationId)}`, { method: "DELETE", credentials: "same-origin", cache: "no-store" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.revoked) throw new Error(result.error || "Access could not be revoked.");
      setDelivery(null); setActiveDelivery(null); setMessage("External presentation access has been revoked.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Access could not be revoked."); }
    finally { setBusy(false); }
  }

  return <details className="rounded-xl border border-emerald-700/40 bg-slate-900/80 p-3 text-sm text-slate-100">
    <summary className="cursor-pointer font-semibold">Prepare for External Delivery</summary>
    <p className="mt-2 text-xs text-slate-300">Creates a read-only audience link and a single-use private presenter invitation for this presentation. Access expires within 30 days. Link delivery by email is not configured here.</p>
    <div className="mt-3 grid gap-2 md:grid-cols-[minmax(14rem,1fr)_8rem_auto]">
      <label className="grid gap-1">Presenter email<input type="email" autoComplete="email" maxLength={320} value={email} onChange={e => setEmail(e.target.value)} className="rounded-lg border border-slate-600 bg-slate-950 p-2" /></label>
      <label className="grid gap-1">Expires in<select value={days} onChange={e => setDays(Number(e.target.value))} className="rounded-lg border border-slate-600 bg-slate-950 p-2">{[1, 3, 7, 14, 30].map(value => <option value={value} key={value}>{value} days</option>)}</select></label>
      <button type="button" onClick={() => void prepare()} disabled={busy || !email.trim() || !organisationId || !approved} className="self-end rounded-lg bg-emerald-400 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">{busy ? "Preparing…" : "Prepare links"}</button>
    </div>
    <label className="mt-3 flex items-start gap-2 text-xs"><input type="checkbox" checked={approved} onChange={e => setApproved(e.target.checked)} /><span>I have reviewed this exact presentation and commissioning brief, confirmed no identifiable employee information or individual health details are included, and approve this snapshot for the named consultant.</span></label>
    {delivery && <div className="mt-3 grid gap-2 rounded-lg border border-slate-700 p-3">
      <p className="text-xs">Presenter invitation for <strong>{delivery.presenterEmail}</strong> · expires {new Date(delivery.expiresAt).toLocaleString()}</p>
      <button type="button" onClick={() => void copy(delivery.presenterLink, "Presenter invitation")} className="rounded-lg border border-slate-600 px-3 py-2 text-left">Copy presenter invitation link (single use)</button>
      <button type="button" onClick={() => void copy(delivery.audienceLink, "Audience link")} className="rounded-lg border border-slate-600 px-3 py-2 text-left">Copy audience link (shareable for this session)</button>
      <p className="text-xs text-amber-200">No email is sent. Use your approved email channel. The audience link can be redistributed until expiry; it grants audience-only access and can be revoked here.</p>
      <button type="button" onClick={() => void revoke()} disabled={busy} className="justify-self-start rounded-lg border border-red-500/50 px-3 py-2 text-red-200">Revoke external access</button>
    </div>}
    {!delivery && activeDelivery && <div className="mt-3 grid gap-2 rounded-lg border border-slate-700 p-3"><p>Active delivery for <strong>{activeDelivery.presenter_email}</strong> · expires {new Date(activeDelivery.expires_at).toLocaleString()}. Invitation links are only shown once when prepared.</p><button type="button" onClick={async () => { if (!window.confirm("Revoke this presentation and disable presenter, audience and artwork access?")) return; setBusy(true); try { const response = await fetch(`/api/external-presentations/${encodeURIComponent(activeDelivery.id)}?organisationId=${encodeURIComponent(organisationId)}`, { method: "DELETE", credentials: "same-origin", cache: "no-store" }); const result = await response.json().catch(() => ({})); if (!response.ok || !result.revoked) throw new Error(result.error || "Access could not be revoked."); setActiveDelivery(null); setMessage("External presentation access has been revoked."); } catch (error) { setMessage(error instanceof Error ? error.message : "Access could not be revoked."); } finally { setBusy(false); } }} disabled={busy} className="justify-self-start rounded-lg border border-red-500/50 px-3 py-2 text-red-200">Revoke external access</button></div>}
    {message && <p role="status" className="mt-2 text-xs text-emerald-200">{message}</p>}
  </details>;
}
