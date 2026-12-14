import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const SITE_URL = "https://readunspunnews.com";

function cdata(value: string): string {
  return `<![CDATA[${value.replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;
}

export async function GET() {
  const stories = await prisma.synthesizedStory.findMany({
    orderBy: { publishedAt: { sort: "desc", nulls: "last" } },
    take: 50,
  });

  const items = stories
    .map((story) => {
      const link = `${SITE_URL}/story/${story.id}`;
      const description = story.summary.split("\n")[0].slice(0, 500);
      const pubDate = (story.publishedAt ?? story.createdAt).toUTCString();
      return `    <item>
      <title>${cdata(story.headline)}</title>
      <link>${link}</link>
      <guid isPermaLink="true">${link}</guid>
      <pubDate>${pubDate}</pubDate>
      <description>${cdata(description)}</description>
    </item>`;
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Unspun — news, minus the spin</title>
    <link>${SITE_URL}</link>
    <description>Stories synthesized from many independent outlets, with framing and source identity stripped out.</description>
    <language>en-us</language>
${items}
  </channel>
</rss>`;

  return new NextResponse(xml, {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8" },
  });
}
