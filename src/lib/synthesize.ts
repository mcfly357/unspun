import Anthropic from "@anthropic-ai/sdk";
import { TOPIC_VALUES, type Topic, topicLabel } from "./topics";

export interface SourceSnippet {
  title: string;
  description: string | null;
}

export interface Synthesis {
  headline: string;
  summary: string;
  keyFacts: string[];
  disputedClaims: string[];
  unconfirmed: string[];
  topic: Topic;
  imageQuery: string;
  generatedBy: "claude" | "fallback-extractive";
}

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5";

const SYNTHESIS_TOOL: Anthropic.Tool = {
  name: "submit_synthesis",
  description: "Submit the neutral, fact-checked synthesis of a news story.",
  input_schema: {
    type: "object",
    // Field order matters here, not just for readability: the model reliably
    // drops topic/imageQuery entirely (not just malformed — absent) when
    // they're placed after the array fields, apparently derailed by whatever
    // causes keyFacts/disputedClaims/unconfirmed to occasionally render as
    // "<item>" strings instead of real arrays. Putting the short scalar
    // fields first, before the model gets anywhere near the array fields,
    // eliminates both problems in testing. Do not reorder without retesting.
    properties: {
      headline: { type: "string", description: "A neutral, non-sensational headline." },
      topic: {
        type: "string",
        enum: TOPIC_VALUES,
        description:
          "The single best-fitting topic category. 'other' is a last resort — use a specific category whenever one reasonably applies, including 'entertainment' (celebrities, film, TV, music, arts) and 'sports' (games, athletes, leagues, betting). 'world' covers international news of any kind, not just diplomacy — foreign disasters, accidents, and crime included. Only use 'other' when none of the categories fit at all.",
      },
      imageQuery: {
        type: "string",
        description:
          "A 2-4 word generic stock-photo search term capturing the general subject matter (e.g. 'courtroom gavel', 'stock market screens', 'hospital corridor', 'baseball stadium'). Must be generic enough that the photo could not be mistaken for actual footage of this event — never name the specific people, exact location, or anything unique to this story.",
      },
      summary: {
        type: "string",
        description: "2-4 neutral paragraphs describing what happened, sticking to facts corroborated by multiple sources. No editorializing, no loaded language, no speculation about motives.",
      },
      keyFacts: {
        type: "array",
        items: { type: "string" },
        description: "Short bullet-point facts that are corroborated by multiple sources.",
      },
      disputedClaims: {
        type: "array",
        items: { type: "string" },
        description: "Claims where sources genuinely disagree on the facts (not framing) — describe the disagreement itself, neutrally.",
      },
      unconfirmed: {
        type: "array",
        items: { type: "string" },
        description: "Claims reported by only a single source that the others did not corroborate.",
      },
    },
    required: ["headline", "topic", "imageQuery", "summary", "keyFacts", "disputedClaims", "unconfirmed"],
  },
};

const SYSTEM_PROMPT = `You are a neutral fact-synthesis engine for a news aggregator whose entire purpose is to strip out partisan framing and let readers see only what is actually known.

You will be given several anonymized headline+snippet pairs, each from a different outlet, about the same real-world event. The outlets are NOT identified and you must not guess or mention them.

Your job:
1. Identify the facts that are corroborated across multiple snippets — report only those as "key facts".
2. Write a short neutral summary using plain, non-emotive language. Strip loaded adjectives, framing, and speculation about motive or intent. Report actions and verified outcomes, not characterizations.
3. If snippets conflict on a factual point (e.g. different casualty counts, different quotes), list it under disputedClaims and describe the disagreement itself instead of picking a side.
4. If a claim appears in only one snippet, list it under unconfirmed rather than folding it into the main summary.
5. Never mention outlet names, political leanings, or which snippet a fact came from.
6. Classify the story into the single best-fitting topic category.
7. Suggest a generic stock-photo search term for a purely decorative header image — it must not depict or imply the actual event, people, or location.

Call the submit_synthesis tool with your result.`;

function buildUserPrompt(snippets: SourceSnippet[]): string {
  return snippets
    .map((s, i) => `Snippet ${i + 1}:\nTitle: ${s.title}\nDetails: ${s.description ?? "(none)"}`)
    .join("\n\n");
}

/** Simple, deterministic, no-API-key fallback so the pipeline is runnable immediately. */
function fallbackSynthesize(snippets: SourceSnippet[]): Synthesis {
  const titles = Array.from(new Set(snippets.map((s) => s.title.trim())));
  return {
    headline: titles[0] ?? "Developing story",
    summary:
      `This is a placeholder synthesis generated without an LLM (no ANTHROPIC_API_KEY configured). ` +
      `${snippets.length} independent sources covered this event. Raw reported headlines:\n` +
      titles.map((t) => `- ${t}`).join("\n"),
    keyFacts: titles,
    disputedClaims: [],
    unconfirmed: [],
    topic: "other",
    imageQuery: "newspaper",
    generatedBy: "fallback-extractive",
  };
}

// The model sometimes leaks its own tool-call scaffolding into a list
// field instead of (or inside) a clean JSON array: a whole array collapsed
// into one element containing an embedded `<parameter name="keyFacts">[...]`
// JSON string, a single `<parameter name="item">`/"item1" prefix with no
// closing tag, `<li>...</li>` wrapping, or a stray trailing `</invoke>` /
// `</unconfirmed>` closing tag with no real content at all. Clean all of
// these rather than reject, so a formatting quirk doesn't surface raw
// markup to readers or fall all the way back to no-LLM mode.
const TAG_RE = /<\/?[a-zA-Z][\w-]*(?:\s+[a-zA-Z-]+="[^"]*")*\s*\/?>/g;

function stripTags(s: string): string {
  return s.replace(TAG_RE, "").trim();
}

/** Appends cleaned string(s) from one raw item into `out`, recursing into an
 * embedded JSON array if the whole item turns out to be one (optionally
 * wrapped in a single leading/trailing tag). */
function collectCleanStrings(raw: string, out: string[]): void {
  const trimmed = raw.trim();

  const embeddedArray = trimmed.match(/^(?:<[^>]+>)?(\[[\s\S]*\])(?:<\/[^>]+>)?$/);
  if (embeddedArray) {
    try {
      const inner = JSON.parse(embeddedArray[1]);
      if (Array.isArray(inner)) {
        for (const item of inner) if (typeof item === "string") collectCleanStrings(item, out);
        return;
      }
    } catch {
      // Not actually valid JSON — fall through to plain tag-stripping below.
    }
  }

  const liMatches = [...trimmed.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
  if (liMatches.length > 0) {
    for (const m of liMatches) collectCleanStrings(m, out);
    return;
  }

  const cleaned = stripTags(trimmed);
  if (cleaned) out.push(cleaned);
}

export function toStringArray(v: unknown): string[] {
  const out: string[] = [];

  if (Array.isArray(v)) {
    for (const item of v) if (typeof item === "string") collectCleanStrings(item, out);
    return out;
  }
  if (typeof v !== "string") return [];

  const tagMatches = [...v.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
  if (tagMatches.length > 0) {
    for (const m of tagMatches) collectCleanStrings(m, out);
    return out;
  }

  for (const line of v.split("\n")) {
    collectCleanStrings(line.replace(/^[-*•]\s*/, ""), out);
  }
  return out;
}

type ParsedSynthesis = Omit<Synthesis, "generatedBy">;

/** Thrown instead of letting the raw Anthropic.BadRequestError bubble up as
 * an opaque stack trace — this condition is common enough (a $5 top-up runs
 * out) and user-actionable enough to deserve a message that says so plainly,
 * since it's what ends up in the GitHub Actions failure email. */
export class InsufficientCreditsError extends Error {
  constructor() {
    super(
      "Anthropic API credit balance is too low. Add funds at https://console.anthropic.com/settings/billing — " +
        "RSS fetching and clustering from this run already saved successfully; only synthesis was skipped."
    );
    this.name = "InsufficientCreditsError";
  }
}

/** One API call + parse attempt. Returns null on anything malformed so the
 * caller can retry rather than silently accepting a degraded result. */
async function attemptSynthesis(client: Anthropic, snippets: SourceSnippet[]): Promise<ParsedSynthesis | null> {
  let message;
  try {
    message = await client.messages.create({
      model: MODEL,
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      tools: [SYNTHESIS_TOOL],
      tool_choice: { type: "tool", name: "submit_synthesis" },
      messages: [{ role: "user", content: buildUserPrompt(snippets) }],
    });
  } catch (err) {
    if (
      err instanceof Anthropic.APIError &&
      err.status === 400 &&
      typeof err.message === "string" &&
      err.message.toLowerCase().includes("credit balance")
    ) {
      throw new InsufficientCreditsError();
    }
    throw err;
  }

  const toolUse = message.content.find((b) => b.type === "tool_use");
  if (!toolUse || toolUse.type !== "tool_use") return null;

  const input = toolUse.input as Partial<{
    headline: string;
    summary: string;
    keyFacts: unknown;
    disputedClaims: unknown;
    unconfirmed: unknown;
    topic: unknown;
    imageQuery: unknown;
  }>;

  // A missing/invalid topic is the reliable tell for the field-dropout
  // quirk this schema ordering is meant to prevent — treat it as a failed
  // attempt (triggering a retry) rather than silently defaulting to "other".
  if (
    message.stop_reason === "max_tokens" ||
    typeof input.headline !== "string" ||
    typeof input.summary !== "string" ||
    !TOPIC_VALUES.includes(input.topic as Topic)
  ) {
    return null;
  }

  const topic = input.topic as Topic;
  const imageQuery = typeof input.imageQuery === "string" && input.imageQuery.trim() ? input.imageQuery.trim() : topicLabel(topic);

  return {
    headline: input.headline,
    summary: input.summary,
    keyFacts: toStringArray(input.keyFacts),
    disputedClaims: toStringArray(input.disputedClaims),
    unconfirmed: toStringArray(input.unconfirmed),
    topic,
    imageQuery,
  };
}

export async function synthesizeCluster(snippets: SourceSnippet[]): Promise<Synthesis> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return fallbackSynthesize(snippets);
  }

  const client = new Anthropic({ apiKey });

  const MAX_ATTEMPTS = 3;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const result = await attemptSynthesis(client, snippets);
    if (result) return { ...result, generatedBy: "claude" };
    console.warn(`  (malformed LLM output, attempt ${attempt}/${MAX_ATTEMPTS})`);
  }

  console.warn("  (all synthesis attempts malformed — using fallback synthesis)");
  return fallbackSynthesize(snippets);
}
