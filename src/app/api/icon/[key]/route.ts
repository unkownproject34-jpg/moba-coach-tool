// Same-origin proxy for Data Dragon champion icons so exported images (canvas) are not tainted.
import { getDdragonMeta } from "@/games/lol/ddragon";

export async function GET(_req: Request, ctx: RouteContext<"/api/icon/[key]">) {
  const { key } = await ctx.params;
  const meta = await getDdragonMeta();
  const id = meta?.ids[key.toLowerCase()];
  if (!meta || !id) return new Response(null, { status: 404 });
  const res = await fetch(`${meta.iconBase}${id}.png`);
  if (!res.ok) return new Response(null, { status: 404 });
  return new Response(await res.arrayBuffer(), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" },
  });
}
