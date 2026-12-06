"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { tenantFetch } from "@/lib/tenantFetch";
import { adaptOpsResource, audiencePresentation, type CanonicalPresentation } from "@/lib/presentationCanonical/model";
import { parsePresenterGuidance } from "@/lib/presentationCanonical/teachingGuidance";
import { PRESENTATION_TOKENS } from "@/lib/presentationCanonical/layouts";
import "./canonical-player.css";

type View = "presenter" | "audience";
type Sync = { slideIndex: number; theme: string; showArtwork: boolean; updatedAt: number };
const syncKey = (id: string) => `root-health-presentation-sync:${id}`;
const channelName = (id: string) => `presentation:${id}`;
const safeIndex = (value: unknown, max: number) => Math.max(0, Math.min(Number.isFinite(Number(value)) ? Number(value) : 0, max));

function readSync(id: string): Sync {
  try { const raw = localStorage.getItem(syncKey(id)); if (raw) return JSON.parse(raw) as Sync; } catch {}
  return { slideIndex: 0, theme: "calm", showArtwork: true, updatedAt: Date.now() };
}

function Slide({ model, index, total, showArtwork }: { model: CanonicalPresentation | ReturnType<typeof audiencePresentation>; index: number; total: number; showArtwork: boolean }) {
  const slide = model.slides[index];
  if (!slide) return null;
  const image = showArtwork && slide.artwork.url ? <img className="rp-art-image" src={slide.artwork.url} alt={slide.artwork.alt || "Illustration supporting this slide"} /> : null;
  const points = slide.audience.statements;
  const cards = points.length ? points : [slide.audience.purpose || "A practical learning point."];
  const header = <><p className="rp-eyebrow">{model.presentationStyle || "Root Health Learning"}</p><h1>{slide.audience.title || model.title}</h1>{slide.audience.purpose && <p className="rp-purpose">{slide.audience.purpose}</p>}</>;
  return <article className={`rp-slide rp-layout-${slide.layout}${slide.artwork.placement === "panel" ? " rp-artwork-panel" : ""}`} data-canonical-slide="true" aria-label={`Slide ${index + 1} of ${total}`}>
    <div className="rp-slide-inner">
      {slide.layout === "hero" ? <div className="rp-hero-grid"><div>{header}<p className="rp-hero-takeaway">{model.audienceTakeaway || model.objective}</p>{cards.slice(0, 2).map((item, i) => <p className="rp-bullet" key={i}>{item}</p>)}</div>{image && <figure className="rp-art-panel">{image}</figure>}</div> : <>
        {header}
        {image && slide.artwork.placement === "panel" && <figure className="rp-art-side">{image}</figure>}
        {slide.layout === "divider" ? <div className="rp-divider-message">{cards[0]}</div> : null}
        {slide.layout === "framework" ? <div className="rp-cards rp-cards-framework">{cards.slice(0, 4).map((item, i) => <section className="rp-card" key={i}><span className="rp-number">{String(i + 1).padStart(2, "0")}</span><p>{item}</p></section>)}</div> : null}
        {slide.layout === "evidence" ? <div className="rp-evidence-grid"><section><h2>What is known</h2>{cards.slice(0, Math.ceil(cards.length / 2)).map((item, i) => <p className="rp-bullet" key={i}>{item}</p>)}</section><section><h2>What to learn next</h2>{cards.slice(Math.ceil(cards.length / 2)).map((item, i) => <p className="rp-bullet" key={i}>{item}</p>)}</section></div> : null}
        {slide.layout === "exercise" ? <><div className="rp-exercise">{slide.audience.prompt || cards[0]}</div>{cards.slice(1, 3).map((item, i) => <p className="rp-bullet" key={i}>{item}</p>)}</> : null}
        {slide.layout === "summary" ? <><div className="rp-cards rp-cards-summary">{cards.slice(0, 3).map((item, i) => <section className="rp-card" key={i}><span className="rp-number">0{i + 1}</span><p>{item}</p></section>)}</div>{slide.audience.prompt && <p className="rp-next-step">{slide.audience.prompt}</p>}</> : null}
        {image && slide.artwork.placement === "background" ? <><div className="rp-background-art" aria-hidden="true">{image}</div><div className="rp-background-scrim" aria-hidden="true" /></> : null}
      </>}
      {slide.audience.prompt && slide.layout !== "exercise" && slide.layout !== "summary" && <p className="rp-audience-prompt">{slide.audience.prompt}</p>}
      <footer className="rp-slide-footer"><span>ROOT HEALTH LEARNING</span><span>{String(index + 1).padStart(2, "0")} / {String(total).padStart(2, "0")}</span></footer>
    </div>
  </article>;
}

export default function CanonicalPlayer({ initialView }: { initialView: View }) {
  const params = useParams();
  const searchParams = useSearchParams();
  const resourceId = String((params as Record<string, unknown>)?.id || "").trim();
  const organisationId = String(searchParams.get("organisationId") || "").trim();
  const [view] = useState<View>(initialView);
  const [model, setModel] = useState<CanonicalPresentation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sync, setSync] = useState<Sync>({ slideIndex: 0, theme: "calm", showArtwork: true, updatedAt: Date.now() });
  const [exporting, setExporting] = useState("");
  const [printAll, setPrintAll] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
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
  }, [resourceId, view, organisationId]);

  const publicModel = useMemo(() => model ? audiencePresentation(model) : null, [model]);
  const total = model?.slides.length || 0;
  const index = safeIndex(sync.slideIndex, Math.max(0, total - 1));
  const displayed = view === "audience" ? publicModel : model;
  const displaySlides = printAll && publicModel ? publicModel.slides.map((_, i) => i) : [index];

  function publish(nextIndex: number) {
    if (!resourceId || !total || view !== "presenter") return;
    const next = { ...sync, slideIndex: safeIndex(nextIndex, total - 1), updatedAt: Date.now() };
    setSync(next);
    try { localStorage.setItem(syncKey(resourceId), JSON.stringify(next)); } catch {}
    try { const channel = new BroadcastChannel(channelName(resourceId)); channel.postMessage(next); channel.close(); } catch {}
  }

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
  }, [resourceId, view, total, index, sync]);

  async function download(kind: "pptx" | "pdf") {
    if (!model) return;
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
      link.href = href; link.download = `${model.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "root-health-presentation"}.${kind}`;
      document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(href);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Export could not be created."); }
    finally { setExporting(""); }
  }

  function openAudience() {
    const query = new URLSearchParams({ view: "audience" });
    if (organisationId) query.set("organisationId", organisationId);
    window.open(`/dashboard/resources/canonical/${encodeURIComponent(resourceId)}?${query.toString()}`, "_blank", "noopener,noreferrer");
  }

  const tokenStyle = {
    "--rp-ink": `#${PRESENTATION_TOKENS.colours.ink}`,
    "--rp-paper": `#${PRESENTATION_TOKENS.colours.paper}`,
    "--rp-accent": `#${PRESENTATION_TOKENS.colours.accent}`,
    "--rp-teal": `#${PRESENTATION_TOKENS.colours.teal}`,
    "--rp-coral": `#${PRESENTATION_TOKENS.colours.coral}`,
    "--rp-muted": `#${PRESENTATION_TOKENS.colours.muted}`,
    "--rp-line": `#${PRESENTATION_TOKENS.colours.line}`,
  } as React.CSSProperties;

  if (loading) return <main className="rp-loading">Loading presentation…</main>;
  if (error && !model) return <main className="rp-loading"><div role="alert">{error}</div></main>;
  if (!model || !displayed) return <main className="rp-loading">No presentation content was found.</main>;

  return <main className={`rp-shell rp-view-${view}${printAll ? " rp-print-all" : ""}`} style={tokenStyle}>
    <div className="rp-controls" aria-label="Canonical presentation controls">
      <div><strong>{model.title}</strong><span>{view === "presenter" ? "Private presenter view" : "Audience view"}</span></div>
      {view === "presenter" ? <div className="rp-control-actions">
        <button type="button" onClick={() => publish(index - 1)} disabled={index === 0}>Previous</button>
        <span>Slide {index + 1} / {total}</span>
        <button type="button" onClick={() => publish(index + 1)} disabled={index >= total - 1}>Next</button>
        <button type="button" onClick={openAudience}>Open audience screen</button>
        <button type="button" onClick={() => publishArtwork(!sync.showArtwork)} aria-pressed={sync.showArtwork}>{sync.showArtwork ? "Artwork on" : "Artwork off"}</button>
        <button type="button" onClick={() => download("pptx")} disabled={!!exporting}>{exporting === "pptx" ? "Building PowerPoint…" : "Export editable PowerPoint"}</button>
        <button type="button" onClick={() => download("pdf")} disabled={!!exporting}>{exporting === "pdf" ? "Building PDF…" : "Export audience PDF"}</button>
      </div> : <span className="rp-controlled-label">Presenter-controlled</span>}
    </div>
    {error && <p className="rp-error" role="status">{error}</p>}
    <div className="rp-body">
      <section className="rp-stage" aria-label={view === "presenter" ? "Current audience slide" : "Audience slideshow"}>
        {displaySlides.map((slideIndex) => <Slide key={slideIndex} model={displayed} index={slideIndex} total={total} showArtwork={sync.showArtwork} />)}
        {!printAll && view === "audience" && <p className="rp-audience-footer">Shared by Root Health Learning</p>}
      </section>
      {view === "presenter" && !printAll && <aside className="rp-private-notes" aria-label="Private presenter guidance">
        <p className="rp-private-label">PRIVATE PRESENTER GUIDANCE</p>
        <h2>Slide {index + 1} · {model.slides[index]?.presenter.objective || "Teaching notes"}</h2>
        <div className="rp-guidance-scroll" aria-label="Scrollable slide teaching guidance" tabIndex={0}>
          {parsePresenterGuidance(model.slides[index]?.presenter.notes || "").map(section => (
            <section className="rp-guidance-section" key={section.title}>
              <h3>{section.title}</h3>
              <div>{section.content || "No guidance recorded."}</div>
            </section>
          ))}
          {!model.slides[index]?.presenter.notes && <p>No presenter notes were recorded on this slide.</p>}
        </div>
        {model.source.brief.status === "legacy-partial" && <p className="rp-legacy-note">This saved presentation predates structured brief capture; no original Creator brief was inferred.</p>}
        <a href={`/dashboard/resources?resourceId=${encodeURIComponent(resourceId)}`}>Edit content in Resources</a>
      </aside>}
    </div>
    <button className="rp-print-trigger" type="button" onClick={() => { setPrintAll(true); setTimeout(() => { window.print(); setPrintAll(false); }, 60); }}>Print all slides</button>
  </main>;
}
