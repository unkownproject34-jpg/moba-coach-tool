import "server-only";
// Optional natural-language explanations for comp alternatives via the Claude API.
// Only used when ANTHROPIC_API_KEY is set; callers fall back to templated text otherwise.
// Privacy: only champion keys, roles, archetypes and score numbers are sent — no player names.

import Anthropic from "@anthropic-ai/sdk";

export function explanationsEnabled() {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

export interface ExplainItem {
  original: { role: string; key: string }[];
  swaps: { role: string; from: string; to: string; fromComfort: string; toComfort: string }[];
  archetypeBefore: string | null;
  archetypeAfter: string | null;
  scoreBefore: number;
  scoreAfter: number;
  improvements: string[];
  regressions: string[];
}

const SYSTEM = `You help League of Legends esports coaches compare team compositions.
For each alternative you get the original comp, the champion swaps, archetypes before/after, score numbers
and lists of what improves and what gets worse (computed by a transparent heuristic).
Write 2-3 short sentences per alternative explaining the trade-off in plain coaching language.
Present it as an option for the coach to weigh, never as the single correct choice. Do not invent statistics.`;

/** Short explanations only: Haiku is enough and much cheaper than Opus. */
export const EXPLAIN_MODEL = "claude-haiku-5-5";

/**
 * Request body for one batch of explanations. Haiku 5.5 has no server-side fallback, so no
 * `fallbacks`/beta: a refusal or error simply falls back to the templated text in the UI.
 */
export function buildExplainRequest(items: ExplainItem[], locale: "tr" | "en") {
  return {
    model: EXPLAIN_MODEL,
    max_tokens: 2000,
    output_config: {
      effort: "low" as const,
      format: {
        type: "json_schema" as const,
        schema: {
          type: "object",
          properties: { explanations: { type: "array", items: { type: "string" } } },
          required: ["explanations"],
          additionalProperties: false,
        },
      },
    },
    system: SYSTEM,
    messages: [
      {
        role: "user" as const,
        content: `Language: ${locale === "tr" ? "Turkish" : "English"}. Return exactly ${items.length} explanations, in order.

${JSON.stringify(items, null, 1)}`,
      },
    ],
  };
}

export async function explainAlternatives(items: ExplainItem[], locale: "tr" | "en"): Promise<string[] | null> {
  if (!explanationsEnabled() || items.length === 0) return null;
  const client = new Anthropic();
  try {
    const response = await client.messages.create(buildExplainRequest(items, locale));
    if (response.stop_reason === "refusal") return null;
    const text = response.content.find((b) => b.type === "text");
    if (!text || text.type !== "text") return null;
    const parsed = JSON.parse(text.text) as { explanations?: unknown };
    const out = Array.isArray(parsed.explanations) ? parsed.explanations.filter((x): x is string => typeof x === "string") : [];
    return out.length === items.length ? out : null;
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) console.error("[explain] Anthropic API key rejected");
    else if (e instanceof Anthropic.RateLimitError) console.error("[explain] rate limited");
    else if (e instanceof Anthropic.APIError) console.error(`[explain] API error ${e.status}`);
    else console.error("[explain] failed:", e instanceof Error ? e.message : e);
    return null; // templated text is used instead
  }
}
