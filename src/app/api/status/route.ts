import { hasApiKey } from "@/games/lol/riot/client";
import { defaultPlatform, PLATFORMS } from "@/games/lol/routing";
import { analysisConfig } from "@/core/config";
import { connection } from "next/server";

export async function GET() {
  await connection();
  return Response.json({
    hasApiKey: hasApiKey(),
    defaultPlatform: defaultPlatform(),
    platforms: Object.entries(PLATFORMS).map(([id, p]) => ({ id, label: p.label })),
    matchCountOptions: analysisConfig.matchCountOptions,
    defaultMatchCount: analysisConfig.defaultMatchCount,
    publicPlayerLinks: analysisConfig.features.publicPlayerLinks,
  });
}
