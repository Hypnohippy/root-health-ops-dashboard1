import { notFound } from "next/navigation";
import CanonicalPlayer from "./CanonicalPlayer";

export const dynamic = "force-dynamic";

export default async function CanonicalPresentationPage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  if (process.env.NEXT_PUBLIC_CANONICAL_PRESENTATION_ENABLED !== "true") notFound();
  const query = await searchParams;
  const initialView = query.view === "audience" ? "audience" : "presenter";
  return <CanonicalPlayer initialView={initialView} />;
}
