import { prisma } from "@/lib/db";

export type StoryRow = Awaited<ReturnType<typeof prisma.synthesizedStory.findMany>>[number];

export function parsed(story: StoryRow) {
  return {
    ...story,
    keyFacts: JSON.parse(story.keyFacts) as string[],
    disputedClaims: JSON.parse(story.disputedClaims) as string[],
    unconfirmed: JSON.parse(story.unconfirmed) as string[],
  };
}

export type ParsedStory = ReturnType<typeof parsed>;

/**
 * Next's Data Cache (used by unstable_cache in production) round-trips
 * cached return values through serialization, turning Date fields into
 * plain strings. Apply this to any row that came back from a cached query
 * before relying on publishedAt/createdAt being a real Date.
 */
export function reviveDates<T extends { publishedAt: Date | string | null; createdAt: Date | string }>(
  row: T
): Omit<T, "publishedAt" | "createdAt"> & { publishedAt: Date | null; createdAt: Date } {
  return {
    ...row,
    publishedAt: row.publishedAt ? new Date(row.publishedAt) : null,
    createdAt: new Date(row.createdAt),
  };
}
