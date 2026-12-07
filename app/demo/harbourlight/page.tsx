import { notFound } from "next/navigation";
import CanonicalPlayer from "@/app/dashboard/resources/canonical/[id]/CanonicalPlayer";
import { HARBOURLIGHT_DEMO_RESOURCE_ID, harbourlightDemoModel } from "@/lib/presentationCanonical/harbourlightDemo";
import { HARBOURLIGHT_REVISION_2_ID, harbourlightAcceptanceRevisionModel } from "@/lib/presentationCanonical/harbourlightAcceptanceRevision";

export const dynamic = "force-dynamic";

export default async function HarbourlightPreviewPage({ searchParams }: { searchParams: Promise<{ view?: string | string[]; revision?: string | string[] }> }) {
  if (process.env.NEXT_PUBLIC_CANONICAL_PRESENTATION_ENABLED !== "true") notFound();
  const query = await searchParams;
  const view = query.view === "audience" ? "audience" : "presenter";
  const revision = query.revision === "2";
  return <CanonicalPlayer
    initialView={view}
    demoModel={revision ? harbourlightAcceptanceRevisionModel(view) : harbourlightDemoModel(view)}
    fictionalDemo
    resourceIdOverride={revision ? HARBOURLIGHT_REVISION_2_ID : HARBOURLIGHT_DEMO_RESOURCE_ID}
    audienceHref={revision ? "/demo/harbourlight?revision=2&view=audience" : "/demo/harbourlight?view=audience"}
    audiencePdfHref={revision ? "/api/demo/harbourlight/pdf?revision=2" : undefined}
  />;
}
