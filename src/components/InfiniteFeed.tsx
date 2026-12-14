"use client";

import { useEffect, useRef, useState } from "react";
import { StoryCard } from "@/components/StoryCard";
import type { ParsedStory } from "@/lib/storyParsing";

type SerializedStory = Omit<ParsedStory, "publishedAt" | "createdAt"> & {
  publishedAt: string | null;
  createdAt: string;
};

function reviveDates(story: SerializedStory): ParsedStory {
  return {
    ...story,
    publishedAt: story.publishedAt ? new Date(story.publishedAt) : null,
    createdAt: new Date(story.createdAt),
  };
}

interface InfiniteFeedProps {
  /** id of the last story already rendered server-side — pagination resumes
   * strictly after this row's position, not by numeric offset, so a new
   * story inserted by the pipeline mid-scroll can never shift pages and
   * cause a duplicate or skipped card (see src/app/api/stories/route.ts). */
  initialCursor: string | null;
  initialHasMore: boolean;
  topic?: string;
  region?: string;
  status?: string;
  q?: string;
  regionMode: "default" | "explicit";
}

export function InfiniteFeed({
  initialCursor,
  initialHasMore,
  topic,
  region,
  status,
  q,
  regionMode,
}: InfiniteFeedProps) {
  const [stories, setStories] = useState<ParsedStory[]>([]);
  const [cursor, setCursor] = useState(initialCursor);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loading, setLoading] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadingRef = useRef(false);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) loadMore();
      },
      { rootMargin: "600px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor, hasMore]);

  async function loadMore() {
    if (loadingRef.current || !cursor) return;
    loadingRef.current = true;
    setLoading(true);

    const params = new URLSearchParams();
    if (topic) params.set("topic", topic);
    if (region) params.set("region", region);
    if (status) params.set("status", status);
    if (q) params.set("q", q);
    params.set("regionMode", regionMode);
    params.set("cursor", cursor);

    try {
      const res = await fetch(`/api/stories?${params.toString()}`);
      const data = (await res.json()) as { stories: SerializedStory[]; hasMore: boolean };
      const revived = data.stories.map(reviveDates);
      setStories((prev) => [...prev, ...revived]);
      if (revived.length > 0) setCursor(revived[revived.length - 1].id);
      setHasMore(data.hasMore);
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }

  return (
    <>
      {stories.length > 0 && (
        <div className="grid sm:grid-cols-2 gap-5 mt-5">
          {stories.map((story) => (
            <StoryCard key={story.id} story={story} />
          ))}
        </div>
      )}
      {hasMore && <div ref={sentinelRef} className="h-1" />}
      {loading && (
        <p className="text-center font-sans text-sm text-ink-soft py-6">Loading more stories&hellip;</p>
      )}
      {!hasMore && stories.length > 0 && (
        <p className="text-center font-sans text-sm text-ink-soft py-6">You&rsquo;ve reached the end.</p>
      )}
    </>
  );
}
