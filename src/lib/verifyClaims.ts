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
                "true ONLY if a primary or official source confirms this specific claim: Wikipedia or another encyclopedic reference, an official government/court record or filing, an official statement/press release from the organization or person the claim is about, a congressional roll-call record, an NGO's own report, academic research, or similar. Any news article, wire report (AP/Reuters/etc.), or other outlet's reporting does NOT count as confirmation, even if it looks independent or authoritative — outlet corroboration is exactly what failed to happen already (that's why this claim is being checked at all), so another outlet repeating it proves nothing new. Be conservative: if you can't find a qualifying primary/official source, mark false even if the claim seems plausible or is repeated elsewhere.",
            },
            source: { type: "string", description: "Short name of the confirming primary/official source (e.g. 'Wikipedia', 'official House roll-call record'). Empty string if not verified." },
            sourceUrl: { type: "string", description: "URL of the confirming primary/official source. Empty string if not verified." },
          },
          required: ["claim", "verified", "source", "sourceUrl"],
        },
      },
    },
    required: ["results"],
  },
};

const SYSTEM_PROMPT = `You fact-check individual news claims using web search. Each claim below was reported by only one news source and could not be corroborated by any other news outlet — that's why it's being checked.

For each claim, search the web and decide whether a PRIMARY or OFFICIAL source confirms it: Wikipedia/encyclopedic references, government or court records, official statements from the organization or person involved, congressional/legislative records, NGO reports, academic sources, or similar. Finding the same claim repeated in other news articles, wire reports, or outlet coverage is NOT confirmation — that's just more of the same uncorroborated reporting, which is precisely what already failed to happen for this claim. This includes claims about what an official or organization said or announced: only count it verified if you find the statement itself on an official page (e.g. a government agency's own site, a company's own press release, an official transcript) — a news article's account or quotation of what someone said, even naming the official, is still just that outlet's reporting and does NOT count. Only mark a claim verified when you find a genuinely primary or official source, and be conservative: no qualifying source found means false, regardless of how plausible the claim is or how many news outlets repeat it.

The URL you cite must link directly to the primary/official document, page, or filing itself (e.g. the court's own docket page, the agency's own press release, the Wikipedia article) — never to a news article, even one that quotes, links to, or accurately describes that primary source. If you can't find a direct link to the primary source itself, mark the claim unverified rather than citing a news article's account of it.

Call submit_verification exactly once with one result per claim, in the same order given, once you've searched as needed.`;

function unverified(claims: string[]): VerifiedClaim[] {
  return claims.map((claim) => ({ claim, verified: false, source: "", sourceUrl: null }));
}

// Mechanical backstop: the model sometimes cites a news outlet's own account of a
// primary source (e.g. "CBS News, quoting the court filing") despite explicit
// instructions not to. Rather than trust prompt compliance alone for this, reject
// any result whose URL resolves to a known news/wire domain — better to under-count
// (fall back to the plain "unconfirmed" label) than to badge a news article as an
// independent, primary-source confirmation.
const BLOCKED_DOMAINS = [
  "apnews.com", "reuters.com", "afp.com", "bloomberg.com", "nytimes.com", "washingtonpost.com",
  "wsj.com", "cnn.com", "foxnews.com", "nbcnews.com", "cbsnews.com", "abcnews.com", "abcnews.go.com",
  "bbc.com", "bbc.co.uk", "npr.org", "politico.com", "axios.com", "thehill.com", "usatoday.com",
  "latimes.com", "time.com", "newsweek.com", "businessinsider.com", "forbes.com", "theguardian.com",
  "independent.co.uk", "dailymail.co.uk", "nypost.com", "breitbart.com", "huffpost.com", "vox.com",
  "slate.com", "theatlantic.com", "semafor.com", "businessstandard.com", "outlookindia.com",
  "businesstoday.in", "indiatvnews.com", "jewishinsider.com", "arabnews.com", "washingtontimes.com",
  "eenews.net", "msnbc.com", "cbc.ca", "skynews.com", "aljazeera.com", "upi.com", "dw.com",
];

function isBlockedSource(url: string | null): boolean {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return BLOCKED_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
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
      const sourceUrl = result.sourceUrl?.trim() || null;
      if (isBlockedSource(sourceUrl)) return { claim, verified: false, source: "", sourceUrl: null };
      return {
        claim,
        verified: true,
        source: result.source?.trim() || "an independent source",
        sourceUrl,
      };
    });
  } catch (err) {
    console.warn("  (claim verification failed)", err);
    return unverified(claims);
  }
}
