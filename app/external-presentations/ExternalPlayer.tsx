"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import SolutionSlide from "@/app/dashboard/resources/SolutionSlide";
import PresenterGuidance from "@/app/dashboard/resources/PresenterGuidance";
import styles from "./external-player.module.css";

type PlayerRole = "presenter" | "audience";
type PlayerMode = "standard" | "direct";
type GuidanceSection = { title: string; content: string };
type ConsultantBrief = {
  sourceStatus: string; employerContext: string; selectionRationale: string; audience: string; audienceKnowledge: string;
  learningObjectives: string[]; intendedOutcomes: string; evidenceStatus: string; evidenceContext: string;
  limitations: string[]; duration: string; deliveryFormat: string; equipment: string; preparation: string[];
  sessionRunSheet: Array<{ slide: number; title: string; objective: string; timing: string; activity: string; discussion: string }>;
};
type PresenterSlide = { audience: unknown; goal?: string; notes?: unknown; professionalGuidance?: GuidanceSection[] };
type PlayerState = {
  id: string; role: PlayerRole; title?: string; objective?: string; expiresAt?: string;
  consultantBrief?: ConsultantBrief | null;
  slides?: PresenterSlide[]; presentation?: { title: string; content: { slides: unknown[] } };
  currentSlideIndex: number; stateUpdatedAt: string;
};

export function presenterNavigationTarget(key: string, current: number, slideCount: number): number | null {
  if (slideCount < 1) return null;
  if (key === "ArrowRight" || key === "PageDown" || key === " " || key === "Spacebar") return Math.min(slideCount - 1, current + 1);
  if (key === "ArrowLeft" || key === "PageUp") return Math.max(0, current - 1);
  if (key === "Home") return 0;
  if (key === "End") return slideCount - 1;
  return null;
}

export default function ExternalPlayer({ id, role, mode = "standard" }: { id: string; role: PlayerRole; mode?: PlayerMode }) {
  const [data, setData] = useState<PlayerState | null>(null);
  const [error, setError] = useState("");
  const [guidanceMode, setGuidanceMode] = useState<"novice" | "professional">("novice");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const audienceStageRef = useRef<HTMLDivElement>(null);
  const load = useCallback(async (signal?: AbortSignal) => {
    const endpoint = mode === "direct" ? "display" : `view?role=${role}`;
    const response = await fetch(`/api/external-presentations/${encodeURIComponent(id)}/${endpoint}`, { cache: "no-store", credentials: "same-origin", signal });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "Presentation access is unavailable.");
    setData(payload);
    setError("");
  }, [id, mode, role]);

  useEffect(() => {
    const controller = new AbortController();
    const initialLoad = window.setTimeout(() => {
      void load(controller.signal).catch(e => { if (e?.name !== "AbortError") setError(e?.message || "Presentation access is unavailable."); });
    }, 0);
    if (role === "audience" || mode === "direct") {
      const timer = window.setInterval(() => {
        void fetch(`/api/external-presentations/${encodeURIComponent(id)}/state`, { cache: "no-store", credentials: "same-origin" })
          .then(async response => { const payload = await response.json().catch(() => ({})); if (!response.ok) throw new Error(payload.error || "Audience connection lost."); return payload; })
          .then(state => setData(old => old ? { ...old, currentSlideIndex: state.currentSlideIndex, stateUpdatedAt: state.stateUpdatedAt } : old))
          .catch(e => setError(e?.message || "Audience connection lost."));
      }, 1200);
      return () => { controller.abort(); window.clearTimeout(initialLoad); window.clearInterval(timer); };
    }
    return () => { controller.abort(); window.clearTimeout(initialLoad); };
  }, [load, role, mode, id]);

  const slides = useMemo(() => role === "presenter" && mode !== "direct" ? data?.slides || [] : data?.presentation?.content?.slides || [], [data, mode, role]);
  const index = Math.max(0, Math.min(data?.currentSlideIndex || 0, Math.max(0, slides.length - 1)));
  const current = slides[index];

  const navigate = useCallback(async (next: number) => {
    if (role !== "presenter" || !data) return;
    const response = await fetch(`/api/external-presentations/${encodeURIComponent(id)}/state`, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ currentSlideIndex: Math.max(0, Math.min(next, slides.length - 1)) }) });
    if (!response.ok) { const body = await response.json().catch(() => ({})); setError(body.error || "Slide position could not be updated."); return; }
    const state = await response.json(); setData(old => old ? { ...old, currentSlideIndex: state.currentSlideIndex, stateUpdatedAt: state.stateUpdatedAt } : old);
  }, [data, id, role, slides.length]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && document.fullscreenElement) {
        event.preventDefault();
        void document.exitFullscreen().catch(() => undefined);
        return;
      }
      if (role !== "presenter") return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (target?.isContentEditable || tag === "input" || tag === "textarea" || tag === "select" || (tag === "button" && (event.key === " " || event.key === "Enter"))) return;
      const next = presenterNavigationTarget(event.key, index, slides.length);
      if (next === null) return;
      event.preventDefault();
      if (next !== index) void navigate(next);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [role, index, slides.length, navigate]);

  async function openAudience() {
    if (role !== "presenter") return;
    const audienceWindow = window.open("about:blank", "root-health-audience");
    if (!audienceWindow) { setError("Allow this one audience window to open, or copy a fresh audience link from the presenter view."); return; }
    audienceWindow.opener = null;
    const response = await fetch(`/api/external-presentations/${encodeURIComponent(id)}/audience-link`, { method: "POST", credentials: "same-origin" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.url) { audienceWindow.close(); setError(payload.error || "Audience link could not be created."); return; }
    audienceWindow.location.replace(payload.url);
  }

  async function openDirectSlideshow() {
    if (role !== "presenter" || mode === "direct") return;
    const displayWindow = window.open(`/external-presentations/${encodeURIComponent(id)}/slideshow`, "root-health-direct-slideshow");
    if (!displayWindow) setError("Allow this slideshow window to open, or open the direct slideshow from the presenter console.");
    else displayWindow.opener = null;
  }

  async function fullscreen() {
    try {
      const stage = audienceStageRef.current;
      if (!stage) return;
      if (document.fullscreenElement === stage) await document.exitFullscreen();
      else if (!document.fullscreenElement) {
        await stage.requestFullscreen();
        // Keep Space/arrow navigation on the presenter-owned display after
        // entering fullscreen, instead of leaving focus on the Fullscreen button.
        if (mode === "direct") stage.focus({ preventScroll: true });
      }
      else await document.exitFullscreen();
    }
    catch { setError("Fullscreen is not available in this browser window."); }
  }

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  if (error && !data) return <main className="min-h-screen bg-slate-950 p-8 text-white"><h1>Presentation unavailable</h1><p role="alert">{error}</p></main>;
  if (!data || !current) return <main className="min-h-screen bg-slate-950 p-8 text-white"><p>Opening your presentation…</p></main>;
  const audienceSlide = role === "presenter" && mode !== "direct" ? (current as PresenterSlide).audience : current;
  const guidance = role === "presenter" && mode !== "direct" ? current as PresenterSlide : null;
  return <main className={`solution-present min-h-screen bg-slate-950 text-slate-100 ${styles.page}`}>
    {role === "presenter" && mode !== "direct" ? <nav className="solution-present-controls root-presentation-controls" aria-label="Presenter controls">
      <button type="button" aria-label="Previous slide" onClick={() => void navigate(index - 1)} disabled={index === 0}>Previous</button>
      <label>Slide <select aria-label="Jump to slide" value={index} onChange={e => void navigate(Number(e.target.value))}>{slides.map((_, i) => <option key={i} value={i}>{i + 1} / {slides.length}</option>)}</select></label>
      <span aria-live="polite">Slide {index + 1} of {slides.length}</span>
      <button type="button" aria-label="Next slide" onClick={() => void navigate(index + 1)} disabled={index >= slides.length - 1}>Next</button>
      <button type="button" onClick={() => void openAudience()}>Open audience screen</button>
      <button type="button" onClick={() => void openDirectSlideshow()}>Open direct slideshow</button>
      <span className={styles.keyboardHelp}>Space / → next · ← previous · Home / End</span>
    </nav> : mode !== "direct" ? <nav className="solution-present-controls root-presentation-controls" aria-label="Audience controls">
      <span>Root Health presentation · following presenter</span><span aria-live="polite">Slide {index + 1} / {slides.length}</span><button type="button" aria-label={isFullscreen ? "Exit fullscreen" : "Show slide fullscreen"} onClick={() => void fullscreen()}>{isFullscreen ? "Exit fullscreen" : "Fullscreen"}</button>
    </nav> : null}
    {error && <p role="status" className="mx-auto max-w-4xl px-4 py-2 text-sm text-amber-200">{error}</p>}
    {role === "audience" || mode === "direct" ? <div ref={audienceStageRef} tabIndex={mode === "direct" ? 0 : undefined} className={`${styles.audienceStage} ${mode === "direct" ? styles.directStage : ""}`} aria-label="Audience slide">
      <div className={styles.slideFrame}><SolutionSlide slide={audienceSlide} index={index} total={slides.length} /></div>
      {mode === "direct" && <nav className={styles.directControls} aria-label="Direct slideshow controls">
        <button type="button" aria-label="Previous slide" onClick={() => void navigate(index - 1)} disabled={index === 0}>Previous</button>
        <span aria-live="polite">Slide {index + 1} / {slides.length}</span>
        <button type="button" aria-label="Next slide" onClick={() => void navigate(index + 1)} disabled={index >= slides.length - 1}>Next</button>
        <button type="button" aria-label={isFullscreen ? "Exit fullscreen" : "Show slide fullscreen"} onClick={() => void fullscreen()}>{isFullscreen ? "Exit fullscreen" : "Fullscreen"}</button>
      </nav>}
    </div> : <div className={styles.presenterLayout}>
      <div className={styles.presenterSlide}><SolutionSlide slide={audienceSlide} index={index} total={slides.length} /></div>
      {guidance && <aside className={styles.presenterNotes} aria-label="Private presenter notes">
        <div className={styles.objectives}><h2>Presentation objective</h2><p>{data.objective || "No presentation objective recorded."}</p><h2>Slide objective</h2><p>{guidance.goal || "No objective recorded."}</p></div>
        <div className="mt-4 flex gap-2" role="group" aria-label="Private presenter guidance mode">
          <button type="button" aria-pressed={guidanceMode === "novice"} onClick={() => setGuidanceMode("novice")} className="rounded-full border border-emerald-400/60 px-3 py-1.5 text-sm">Novice · full script</button>
          <button type="button" aria-pressed={guidanceMode === "professional"} onClick={() => setGuidanceMode("professional")} className="rounded-full border border-emerald-400/60 px-3 py-1.5 text-sm">Professional · delivery cues</button>
        </div>
        {guidanceMode === "novice" ? <PresenterGuidance notes={guidance.notes} /> : <section className="mt-3 space-y-3" aria-label="Professional subject guidance">
          {(guidance.professionalGuidance || []).length ? (guidance.professionalGuidance || []).map((section, sectionIndex) => <article key={`${section.title}-${sectionIndex}`} className="rounded-xl border border-emerald-700/30 bg-slate-900/70 p-3"><h3 className="font-semibold">{section.title}</h3><p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{section.content}</p></article>) : <p role="status">Structured professional cues were not recorded for this legacy presentation. Select Novice for the saved full guidance, or review the commissioning briefing.</p>}
        </section>}
        {data.consultantBrief && <details className="mt-4 rounded-xl border border-emerald-700/40 bg-slate-900/70 p-3" open>
          <summary className="cursor-pointer font-semibold">Private consultant briefing · recorded commissioning facts</summary>
          <p className="mt-2 text-xs text-slate-400">{data.consultantBrief.sourceStatus}</p>
          <dl className="mt-3 space-y-3 text-sm">
            <div><dt className="font-semibold">Employer context</dt><dd className="whitespace-pre-wrap">{data.consultantBrief.employerContext}</dd></div>
            <div><dt className="font-semibold">Why selected</dt><dd className="whitespace-pre-wrap">{data.consultantBrief.selectionRationale}</dd></div>
            <div><dt className="font-semibold">Audience and experience</dt><dd>{data.consultantBrief.audience} · {data.consultantBrief.audienceKnowledge}</dd></div>
            <div><dt className="font-semibold">Learning objectives</dt><dd>{data.consultantBrief.learningObjectives.length ? <ul className="list-disc pl-5">{data.consultantBrief.learningObjectives.map((objective, objectiveIndex) => <li key={objectiveIndex}>{objective}</li>)}</ul> : "Not recorded."}</dd></div>
            <div><dt className="font-semibold">Intended outcomes</dt><dd className="whitespace-pre-wrap">{data.consultantBrief.intendedOutcomes}</dd></div>
            <div><dt className="font-semibold">Evidence status</dt><dd>{data.consultantBrief.evidenceStatus}</dd><dd className="whitespace-pre-wrap">{data.consultantBrief.evidenceContext}</dd></div>
            <div><dt className="font-semibold">Duration · delivery · equipment</dt><dd>{data.consultantBrief.duration} · {data.consultantBrief.deliveryFormat}</dd><dd>{data.consultantBrief.equipment}</dd></div>
            <div><dt className="font-semibold">Limitations</dt><dd><ul className="list-disc pl-5">{data.consultantBrief.limitations.map((limitation, limitationIndex) => <li key={limitationIndex}>{limitation}</li>)}</ul></dd></div>
            <div><dt className="font-semibold">Preparation</dt><dd><ul className="list-disc pl-5">{data.consultantBrief.preparation.map((item, itemIndex) => <li key={itemIndex}>{item}</li>)}</ul></dd></div>
          </dl>
          <div className="mt-4 space-y-3"><h3 className="font-semibold">Session run sheet</h3>{data.consultantBrief.sessionRunSheet.map(row => <article key={row.slide} className="rounded-lg border border-slate-700 p-3"><h4 className="font-semibold">Slide {row.slide} · {row.title}</h4><p className="mt-1 text-xs text-emerald-100">{row.timing}</p><p className="mt-2">{row.objective}</p><p className="mt-2 whitespace-pre-wrap">{row.activity}</p><p className="mt-2 whitespace-pre-wrap">{row.discussion}</p></article>)}</div>
        </details>}
      </aside>}
    </div>}
    {data.expiresAt && <p className="p-3 text-center text-xs text-slate-500">This delivery expires {new Date(data.expiresAt).toLocaleString()}.</p>}
  </main>;
}
