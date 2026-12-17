import { NextRequest, NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/db";
import { parsed, reviveDates } from "@/lib/storyParsing";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;
const FEED_CACHE_SECONDS = 60;

const getStoriesPage = unstable_cache(
  async (where: Record<string, unknown>, cursor: string | undefined) => {
    return prisma.synthesizedStory.findMany({
      where,
      orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { id: "desc" }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: PAGE_SIZE + 1,
    });
  },
  ["stories-page"],
  { revalidate: FEED_CACHE_SECONDS, tags: ["stories"] }
);

/**
 * Powers infinite scroll on the homepage feed — mirrors the same where-clause
 * logic as src/app/page.tsx's initial server-rendered query so page 2+ never
 * disagrees with page 1 about what belongs in the feed.
 *
 * Paginates by cursor (the previous page's last story id), not a numeric
 * offset: the pipeline inserts new stories every ~30 minutes, and an offset
 * would silently shift under a page that's mid-scroll, causing duplicate or
 * skipped cards. A cursor resumes strictly after a specific row regardless
 * of what else gets inserted elsewhere in the meantime.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const topic = searchParams.get("topic") || undefined;
  const region = searchParams.get("region") || undefined;
  const status = searchParams.get("status") || undefined;
  const q = searchParams.get("q") || undefined;
  const regionMode = searchParams.get("regionMode"); // "default" | "explicit"
  const cursor = searchParams.get("cursor") || undefined;

  const where: Record<string, unknown> = {};
  if (topic) where.topic = topic;
  if (status) where.status = status;
  if (q) {
    where.OR = [
      { headline: { contains: q, mode: "insensitive" } },
      { summary: { contains: q, mode: "insensitive" } },
      { keyFacts: { contains: q, mode: "insensitive" } },
      { disputedClaims: { contains: q, mode: "insensitive" } },
      { unconfirmed: { contains: q, mode: "insensitive" } },
    ];
  }
  if (regionMode === "default") {
    where.region = "us";
  } else if (region && region !== "all") {
    where.region = region;
  }

  const rows = await getStoriesPage(where, cursor);

  const hasMore = rows.length > PAGE_SIZE;
  const stories = rows.slice(0, PAGE_SIZE).map(reviveDates).map(parsed);

  return NextResponse.json({ stories, hasMore });
}
