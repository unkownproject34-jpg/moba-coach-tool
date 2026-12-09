import "server-only";
// Claude parsing of a coach's text into a comp brief. Used only when ANTHROPIC_API_KEY is set; without it the
// Comp Builder shows the form only. Privacy: the text the coach typed is sent, plus nothing else (no player names).

import Anthropic from "@anthropic-ai/sdk";
import { buildBriefRequest, interpretBriefReply, type InterpretResult } from "@/core/comp/brief-nl";
import type { BriefEnv } from "@/core/comp/brief";
import { explanationsEnabled } from "./explain";

export type ParseOutcome = { status: "disabled" } | { status: "failed" } | ({ status: "ok" } & InterpretResult);

export async function parseBriefText(text: string, locale: "tr" | "en", env: BriefEnv): Promise<ParseOutcome> {
  if (!explanationsEnabled()) return { status: "disabled" };
  const client = new Anthropic();
  try {
    const response = await client.messages.create(buildBriefRequest(text, locale));
    if (response.stop_reason === "refusal") return { status: "failed" };
    const block = response.content.find((b) => b.type === "text");
    if (!block || block.type !== "text") return { status: "failed" };
    const raw = JSON.parse(block.text) as unknown;
    return { status: "ok", ...interpretBriefReply(raw, text, env) };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) console.error("[brief] Anthropic API key rejected");
    else if (e instanceof Anthropic.RateLimitError) console.error("[brief] rate limited");
    else if (e instanceof Anthropic.APIError) console.error(`[brief] API error ${e.status}`);
    else console.error("[brief] failed:", e instanceof Error ? e.message : e);
    return { status: "failed" };
  }
}
