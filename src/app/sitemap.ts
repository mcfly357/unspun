import type { MetadataRoute } from "next";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/db";

const SITE_URL = "https://readunspunnews.com";

const getSitemapStories = unstable_cache(
  async () => {
    return prisma.synthesizedStory.findMany({
      select: { id: true, publishedAt: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 1000,
    });
  },
  ["sitemap-stories"],
  { revalidate: 300, tags: ["stories"] }
);

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const stories = await getSitemapStories();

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
