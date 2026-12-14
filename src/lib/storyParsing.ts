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
