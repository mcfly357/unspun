// Independent fact-check for single-source ("unconfirmed") claims, using
// Claude's hosted web_search tool against the open internet — separate from
// and in addition to the cross-source corroboration synthesis already does.
//
// Scope, deliberately narrow: this only ever runs on claims our own RSS
// sources could *not* corroborate with each other. It never touches
// disputedClaims (sources actively disagreeing is a different problem a web
// search can't referee) and it never upgrades a story's overall status —
// "Evidence reviewed" still means "corroborated across our sources", full
// stop. A claim independently confirmed here gets its own separate citation
// instead, so we're never silently claiming more authority than we have.
//
// Uses a plain fetch against the Messages API (not the installed SDK, which
// predates the web_search tool) to avoid a dependency bump for one feature.

const API_URL = "https://api.anthropic.com/v1/messages";
const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5";
const MAX_CLAIMS_PER_STORY = 6;

export interface VerifiedClaim {
  claim: string;
  verified: boolean;
  source: string;
  sourceUrl: string | null;
}

const VERIFY_TOOL = {
  name: "submit_verification",
  description: "Submit the fact-check result for each claim, in the same order given.",
  input_schema: {
    type: "object",
    properties: {
      results: {
        type: "array",
        items: {
          type: "object",
          properties: {
            claim: { type: "string" },
            verified: {
              type: "boolean",
              description:
                "true only if an independent, authoritative source confirms this specific claim — e.g. Wikipedia, an official biography, government records, or the subject's own public statement. A second news outlet repeating the same unsourced claim does NOT count. Be conservative: if search results are thin, ambiguous, or inconclusive, mark false.",
            },
            source: { type: "string", description: "Short name of the confirming source (e.g. 'Wikipedia'). Empty string if not verified." },
            sourceUrl: { type: "string", description: "URL of the confirming source. Empty string if not verified." },
          },
          required: ["claim", "verified", "source", "sourceUrl"],
        },
      },
    },
    required: ["results"],
  },
};

const SYSTEM_PROMPT = `You fact-check individual news claims using web search. For each claim given, search the web and decide whether it is independently confirmed by an authoritative source other than the news coverage that originated it. Call submit_verification exactly once with one result per claim, in the same order given, once you've searched as needed.`;

function unverified(claims: string[]): VerifiedClaim[] {
  return claims.map((claim) => ({ claim, verified: false, source: "", sourceUrl: null }));
}

/** Best-effort — any failure degrades to "nothing independently verified" rather than breaking the pipeline. */
export async function verifyUnconfirmedClaims(claims: string[]): Promise<VerifiedClaim[]> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey || claims.length === 0) return unverified(claims);

  const subset = claims.slice(0, MAX_CLAIMS_PER_STORY);

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 2048,
        system: SYSTEM_PROMPT,
        tools: [
          { type: "web_search_20250305", name: "web_search", max_uses: subset.length * 2 },
          VERIFY_TOOL,
        ],
        messages: [
          {
            role: "user",
            content: subset.map((c, i) => `Claim ${i + 1}: ${c}`).join("\n\n"),
          },
        ],
      }),
    });

    if (!res.ok) {
      console.warn(`  (claim verification failed: HTTP ${res.status})`);
      return unverified(claims);
    }

    const message = (await res.json()) as { content: Array<{ type: string; name?: string; input?: unknown }> };
    const toolUse = message.content.find((b) => b.type === "tool_use" && b.name === "submit_verification");
    if (!toolUse) return unverified(claims);

    const input = toolUse.input as { results?: unknown };
    if (!Array.isArray(input.results)) return unverified(claims);

    const results = input.results as Array<Partial<VerifiedClaim>>;
    const byClaim = new Map(
      results
        .filter((r): r is VerifiedClaim => typeof r.claim === "string" && typeof r.verified === "boolean")
        .map((r) => [r.claim, r])
    );

    return claims.map((claim) => {
      const result = byClaim.get(claim);
      if (!result || !result.verified) return { claim, verified: false, source: "", sourceUrl: null };
      return {
        claim,
        verified: true,
        source: result.source?.trim() || "an independent source",
        sourceUrl: result.sourceUrl?.trim() || null,
      };
    });
  } catch (err) {
    console.warn("  (claim verification failed)", err);
    return unverified(claims);
  }
}
