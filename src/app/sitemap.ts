import type { MetadataRoute } from "next";
import { prisma } from "@/lib/db";

const SITE_URL = "https://readunspunnews.com";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const stories = await prisma.synthesizedStory.findMany({
    select: { id: true, publishedAt: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 1000,
  });

  return [
    { url: SITE_URL, changeFrequency: "hourly", priority: 1 },
    { url: `${SITE_URL}/how-it-works`, changeFrequency: "monthly", priority: 0.5 },
    ...stories.map((story) => ({
      url: `${SITE_URL}/story/${story.id}`,
      lastModified: story.publishedAt ?? story.createdAt,
      changeFrequency: "daily" as const,
      priority: 0.8,
    })),
  ];
}
