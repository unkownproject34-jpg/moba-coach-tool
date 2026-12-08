import "server-only";
// Optional short Claude summary of a weekly report (claude-haiku-5-5). Falls back to null (the page
// then shows the templated text). Privacy: no player names are sent, only numbers and champion keys.

import Anthropic from "@anthropic-ai/sdk";
import type { WeeklyReportData } from "@/core/report/weekly";

export const REPORT_MODEL = "claude-haiku-5-5";

export async function summarizeReport(data: WeeklyReportData): Promise<string | null> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return null;
  // Anonymise: "Oyuncu 1", "Oyuncu 2", ... in roster order.
  const anon = {
    ...data,
    players: data.players.map((p, i) => ({ ...p, displayName: `Oyuncu ${i + 1}`, playerId: undefined })),
  };
  try {
    const client = new Anthropic({ apiKey: key });
    const res = await client.messages.create({
      model: REPORT_MODEL,
      max_tokens: 400,
      system:
        "Bir LoL esports koçu için haftalık takım raporunu 3-4 kısa cümleyle Türkçe özetle. Sadece verilen sayıları kullan, uydurma. Öneri değil gözlem yaz.",
      messages: [{ role: "user", content: JSON.stringify(anon) }],
    });
    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    return text || null;
  } catch (e) {
    console.error("[report] summary failed:", e instanceof Error ? e.message : e);
    return null;
  }
}
