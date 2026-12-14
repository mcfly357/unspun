import Link from "next/link";
import { topicLabel } from "@/lib/topics";
import { getStoryStatus } from "@/lib/storyStatus";
import { formatStoryDate } from "@/lib/formatDate";
import { StatusBadge } from "@/components/StatusBadge";
import { StoryImage } from "@/components/StoryImage";
import type { ParsedStory } from "@/lib/storyParsing";

export function StoryCard({ story }: { story: ParsedStory }) {
  const status = getStoryStatus(story);
  return (
    <Link
      href={`/story/${story.id}`}
      className="group block rounded-2xl border border-rule bg-paper-raised overflow-hidden shadow-card transition-all hover:shadow-card-hover hover:-translate-y-0.5"
    >
      <StoryImage
        topic={story.topic}
        className="h-32"
        imageUrl={story.imageUrl}
        imagePhotographer={story.imagePhotographer}
        imagePhotographerUrl={story.imagePhotographerUrl}
        linked={false}
      />
      <div className="p-5">
        <div className="flex items-center justify-between gap-3 mb-2">
          <span className="font-sans text-[11px] font-bold uppercase tracking-[0.12em] text-ink-soft">
            {topicLabel(story.topic)} &middot; {formatStoryDate(story.publishedAt ?? story.createdAt)}
          </span>
          <StatusBadge status={status} />
        </div>
        <h3 className="text-lg font-bold leading-snug group-hover:text-accent transition-colors">
          {story.headline}
        </h3>
      </div>
    </Link>
  );
}
