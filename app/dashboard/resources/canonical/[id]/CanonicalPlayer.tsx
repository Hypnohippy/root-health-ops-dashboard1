"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { tenantFetch } from "@/lib/tenantFetch";
import { adaptOpsResource, audiencePresentation, type AudiencePresentation, type AudienceViewPresentation, type CanonicalPresentation } from "@/lib/presentationCanonical/model";
import { parsePresenterGuidance } from "@/lib/presentationCanonical/teachingGuidance";
import { professionalGuidanceSections, rootCalmSlideProps } from "@/lib/presentationCanonical/rootCalmAdapter";
import SolutionSlide from "../../SolutionSlide";
import ExternalDeliveryAction from "../../ExternalDeliveryAction";
import "./canonical-player.css";

type View = "presenter" | "audience";
type PlayerModel = CanonicalPresentation | AudiencePresentation | AudienceViewPresentation;
type Sync = { slideIndex: number; theme: string; showArtwork: boolean; updatedAt: number };
const syncKey = (id: string) => `root-health-presentation-sync:${id}`;
const channelName = (id: string) => `presentation:${id}`;
const safeIndex = (value: unknown, max: number) => Math.max(0, Math.min(Number.isFinite(Number(value)) ? Number(value) : 0, max));

function readSync(id: string): Sync {
  try { const raw = localStorage.getItem(syncKey(id)); if (raw) return JSON.parse(raw) as Sync; } catch {}
  return { slideIndex: 0, theme: "calm", showArtwork: true, updatedAt: Date.now() };
}

function isCanonicalModel(model: PlayerModel): model is CanonicalPresentation {
  return "source" in model && "delivery" in model;
}

export default function CanonicalPlayer({ initialView, demoModel, fictionalDemo = false, resourceIdOverride, audienceHref, audiencePdfHref }: { initialView: View; demoModel?: PlayerModel; fictionalDemo?: boolean; resourceIdOverride?: string; audienceHref?: string; audiencePdfHref?: string }) {
  const params = useParams();
  const searchParams = useSearchParams();
  const resourceId = String(resourceIdOverride || (params as Record<string, unknown>)?.id || "").trim();
  const organisationId = String(searchParams.get("organisationId") || "").trim();
  const [view] = useState<View>(initialView);
  const [model, setModel] = useState<PlayerModel | null>(demoModel || null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sync, setSync] = useState<Sync>({ slideIndex: 0, theme: "calm", showArtwork: true, updatedAt: Date.now() });
  const [exporting, setExporting] = useState("");
  const [presenterMode, setPresenterMode] = useState<"novice" | "professional">("novice");
  const shellRef = useRef<HTMLElement | null>(null);
  const [fullscreenError, setFullscreenError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      if (fictionalDemo) {
        if (!demoModel) setError("The fictional demonstration fixture is unavailable.");
        else { setModel(demoModel); setSync(readSync(resourceId)); }
        setLoading(false);
        return;
      }
      if (!resourceId) { setError("Presentation reference is missing."); setLoading(false); return; }
      setLoading(true); setError("");
      try {
        const query = new URLSearchParams({ view });
        if (organisationId) query.set("organisationId", organisationId);
        const res = await tenantFetch(`/api/resources/${encodeURIComponent(resourceId)}?${query.toString()}`, { cache: "no-store" });
        const data = await res.json();
        if (!res.ok || !data?.resource) throw new Error(data?.error || "Presentation is unavailable.");
        const adapted = adaptOpsResource(data.resource);
        if (active) { setModel(adapted); setSync(readSync(resourceId)); }
      } catch (cause) { if (active) setError(cause instanceof Error ? cause.message : "Presentation is unavailable."); }
      finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, [resourceId, view, organisationId, fictionalDemo, demoModel]);

  const canonicalModel = model && isCanonicalModel(model) ? model : null;
  const publicModel = useMemo(() => model ? (isCanonicalModel(model) ? audiencePresentation(model) : model) : null, [model]);
  const total = model?.slides.length || 0;
  const index = safeIndex(sync.slideIndex, Math.max(0, total - 1));
  const displayed = view === "audience" ? publicModel : model;
  const displaySlides = [index];

  const publish = useCallback((nextIndex: number) => {
    if (!resourceId || !total || view !== "presenter") return;
    const next = { ...sync, slideIndex: safeIndex(nextIndex, total - 1), updatedAt: Date.now() };
    setSync(next);
    try { localStorage.setItem(syncKey(resourceId), JSON.stringify(next)); } catch {}
    try { const channel = new BroadcastChannel(channelName(resourceId)); channel.postMessage(next); channel.close(); } catch {}
  }, [resourceId, total, view, sync]);

  function publishArtwork(showArtwork: boolean) {
    if (!resourceId || view !== "presenter") return;
    const next = { ...sync, showArtwork, updatedAt: Date.now() };
    setSync(next);
    try { localStorage.setItem(syncKey(resourceId), JSON.stringify(next)); } catch {}
    try { const channel = new BroadcastChannel(channelName(resourceId)); channel.postMessage(next); channel.close(); } catch {}
  }

  useEffect(() => {
    if (!resourceId) return;
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(channelName(resourceId));
    const apply = (value: unknown) => {
      const incoming = value as Partial<Sync>;
      setSync(current => ({ ...current, ...incoming, slideIndex: safeIndex(incoming?.slideIndex, Math.max(0, total - 1)), updatedAt: Number(incoming?.updatedAt) || Date.now() }));
    };
    const onStorage = (event: StorageEvent) => { if (event.key === syncKey(resourceId) && event.newValue) { try { apply(JSON.parse(event.newValue)); } catch {} } };
    const onMessage = (event: MessageEvent) => apply(event.data);
    window.addEventListener("storage", onStorage); channel?.addEventListener("message", onMessage);
    setSync(readSync(resourceId));
    return () => { window.removeEventListener("storage", onStorage); channel?.removeEventListener("message", onMessage); channel?.close(); };
  }, [resourceId, total]);

  useEffect(() => {
    if (!resourceId || view !== "presenter" || !total) return;
    const onKey = (event: KeyboardEvent) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes((event.target as HTMLElement | null)?.tagName || "")) return;
      if (["ArrowRight", "PageDown", " "].includes(event.key)) { event.preventDefault(); publish(index + 1); }
      if (["ArrowLeft", "PageUp"].includes(event.key)) { event.preventDefault(); publish(index - 1); }
      if (event.key === "Home") { event.preventDefault(); publish(0); }
      if (event.key === "End") { event.preventDefault(); publish(total - 1); }
    };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, [resourceId, view, total, index, publish]);

  async function download(kind: "pptx" | "pdf" | "package" | "employer-proposal") {
    if (!model || fictionalDemo || !isCanonicalModel(model)) return;
    setExporting(kind); setError("");
    try {
      const query = new URLSearchParams({ format: kind });
      if (organisationId) query.set("organisationId", organisationId);
      const response = await tenantFetch(`/api/resources/${encodeURIComponent(resourceId)}/canonical-export?${query.toString()}`, { cache: "no-store" });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        throw new Error(failure?.error || "Export could not be created.");
      }
      const blob = await response.blob();
      const href = URL.createObjectURL(blob); const link = document.createElement("a");
      const sourceBrief = model.source.brief;
      const companyTitle = sourceBrief.employerName ? `${sourceBrief.employerName}-${sourceBrief.interventionName || model.title}` : `draft-${sourceBrief.interventionName || model.title}`;
      const stem = (kind === "employer-proposal" ? sourceBrief.employerName ? `${sourceBrief.employerName}-workplace-wellbeing-proposal` : "draft-workplace-wellbeing-proposal" : companyTitle).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "root-health-presentation";
      link.href = href; link.download = `${stem}.${kind === "package" ? "zip" : kind === "employer-proposal" ? "pdf" : kind}`;
      document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(href);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Export could not be created."); }
    finally { setExporting(""); }
  }

  function openAudience() {
    const query = new URLSearchParams({ view: "audience" });
    if (organisationId) query.set("organisationId", organisationId);
    window.open(audienceHref || `/dashboard/resources/canonical/${encodeURIComponent(resourceId)}?${query.toString()}`, "_blank", "noopener,noreferrer");
  }

  async function enterAudienceFullscreen() {
    if (view !== "audience" || !shellRef.current) return;
    setFullscreenError("");
    if (!shellRef.current.requestFullscreen) {
      setFullscreenError("Full screen is not supported in this browser. Use the browser's full-screen command instead.");
      return;
    }
    try { await shellRef.current.requestFullscreen(); }
    catch { setFullscreenError("Full screen could not be opened. Use the browser's full-screen command instead."); }
  }

  if (loading) return <main className="rp-loading">Loading presentation…</main>;
  if (error && !model) return <main className="rp-loading"><div role="alert">{error}</div></main>;
  if (!model || !displayed) return <main className="rp-loading">No presentation content was found.</main>;
  if (view === "presenter" && !canonicalModel) return <main className="rp-loading">Private presenter guidance is unavailable.</main>;

  return <main ref={shellRef} className={`rp-shell rp-view-${view}`}>
    {fictionalDemo && <div className="rp-demo-label" role="note">FICTIONAL DEMONSTRATION · READ ONLY</div>}
    <div className="rp-controls" aria-label="Canonical presentation controls">
      <div><strong>{model.title}</strong><span>{view === "presenter" ? "Private presenter view" : "Audience view"}</span></div>
      {view === "presenter" ? <div className="rp-control-actions">
        <button type="button" onClick={() => publish(index - 1)} disabled={index === 0}>Previous</button>
        <span>Slide {index + 1} / {total}</span>
        <button type="button" onClick={() => publish(index + 1)} disabled={index >= total - 1}>Next</button>
        <button type="button" onClick={openAudience}>Open audience screen</button>
        <button type="button" onClick={() => publishArtwork(!sync.showArtwork)} aria-pressed={sync.showArtwork}>{sync.showArtwork ? "Artwork on" : "Artwork off"}</button>
        {!fictionalDemo && <>
          <button type="button" onClick={() => download("employer-proposal")} disabled={!!exporting}>{exporting === "employer-proposal" ? "Building employer proposal…" : "Download employer proposal"}</button>
          <button type="button" onClick={() => download("pptx")} disabled={!!exporting}>{exporting === "pptx" ? "Building PowerPoint…" : "Export editable PowerPoint"}</button>
          <button type="button" onClick={() => download("pdf")} disabled={!!exporting}>{exporting === "pdf" ? "Building PDF…" : "Export audience PDF"}</button>
          <button type="button" onClick={() => download("package")} disabled={!!exporting}>{exporting === "package" ? "Building consultant package…" : "Download consultant handover (.zip)"}</button>
        </>}
      </div> : <div className="rp-control-actions rp-audience-actions">
        <span className="rp-controlled-label">Presenter-controlled</span>
        <span className="rp-audience-instructions">Second screen: move this window to the audience display. Teams/Zoom: share only this Audience window.</span>
        {audiencePdfHref && <a className="rp-control-link" href={audiencePdfHref}>Download audience PDF</a>}
        <button type="button" className="rp-fullscreen-button" aria-label="Present full screen. Press Escape to exit." onClick={() => void enterAudienceFullscreen()}>Present full screen</button>
      </div>}
    </div>
    {view === "presenter" && !fictionalDemo && <div className="mx-auto w-full max-w-6xl px-3 pt-3"><ExternalDeliveryAction resourceId={resourceId} /></div>}
    {error && <p className="rp-error" role="status">{error}</p>}
    {fullscreenError && view === "audience" && <p className="rp-fullscreen-error" role="status">{fullscreenError}</p>}
    <div className="rp-body">
      <section className="rp-stage" aria-label={view === "presenter" ? "Current audience slide" : "Audience slideshow"}>
        {displaySlides.map((slideIndex) => {
          const slideProps = rootCalmSlideProps(displayed.slides[slideIndex], publicModel?.employerName || "");
          return <SolutionSlide key={slideIndex} {...slideProps} showArtwork={sync.showArtwork} index={slideIndex} total={total} />;
        })}
      </section>
      {view === "presenter" && canonicalModel && <aside className="rp-private-notes" aria-label="Private presenter guidance">
        <p className="rp-private-label">PRIVATE PRESENTER GUIDANCE</p>
        <h2>Slide {index + 1} · {canonicalModel.slides[index]?.presenter.objective || "Teaching notes"}</h2>
        <div className="rp-guidance-modes" role="group" aria-label="Presenter guidance level">
          <button type="button" aria-pressed={presenterMode === "novice"} onClick={() => setPresenterMode("novice")}>Novice</button>
          <button type="button" aria-pressed={presenterMode === "professional"} onClick={() => setPresenterMode("professional")}>Professional</button>
        </div>
        <div className="rp-guidance-scroll" aria-label="Scrollable slide teaching guidance" tabIndex={0}>
          {presenterMode === "professional" && professionalGuidanceSections(canonicalModel.slides[index]) ? professionalGuidanceSections(canonicalModel.slides[index])!.map(section => (
            <section className="rp-guidance-section" key={section.title}><h3>{section.title}</h3><div>{section.body}</div></section>
          )) : <>
            {presenterMode === "professional" && <p className="rp-legacy-note">No separate professional cue set is recorded for this saved presentation; showing the full guidance.</p>}
            {parsePresenterGuidance(canonicalModel.slides[index]?.presenter.notes || "").map(section => (
              <section className="rp-guidance-section" key={section.title}><h3>{section.title}</h3><div>{section.content || "No guidance recorded."}</div></section>
            ))}
            {!canonicalModel.slides[index]?.presenter.notes && <p>No presenter notes were recorded on this slide.</p>}
          </>}
        </div>
        {canonicalModel.source.brief.status === "legacy-partial" && <p className="rp-legacy-note">This saved presentation predates structured brief capture; no original Creator brief was inferred.</p>}
        {!fictionalDemo && <a href={`/dashboard/resources?resourceId=${encodeURIComponent(resourceId)}`}>Edit content in Resources</a>}
      </aside>}
    </div>
  </main>;
}
