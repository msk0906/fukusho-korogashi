// 「オッズ更新」ボタンで動くプログラム（Supabase Edge Function：refresh-odds）
//
// - ログインした兄弟だけが使えます。
// - レース当日の発走前だけ動きます。
// - 前回取りに行ってから1分たっていなければ、JRAには取りに行きません。
//
// 登録のしかたはマニュアルを見てください。
import { createClient } from "jsr:@supabase/supabase-js@2";
import { DOMParser } from "jsr:@b-fuze/deno-dom";

const JRA_ODDS = "https://www.jra.go.jp/JRADB/accessO.html";
const COOLDOWN_MINUTES = 1;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

function serviceKey(): string {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  return keys.default ?? Object.values(keys)[0] ?? "";
}

const num = (s: string | null | undefined): number | null => {
  const m = (s ?? "").replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
};
const isScratched = (s: string) => s.includes("取消") || s.includes("除外");

// JRAのオッズページを読み取る（scraper/jra.py の parse_odds と同じ内容）
function parseOdds(html: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const rows: Record<string, unknown>[] = [];
  let waku: number | null = null;
  for (const tr of Array.from(doc?.querySelectorAll("tr") ?? [])) {
    const wImg = tr.querySelector("td.waku img");
    if (wImg) {
      const m = (wImg.getAttribute("alt") ?? "").match(/\d/);
      if (m) waku = Number(m[0]);
    }
    const a = tr.querySelector("td.horse a");
    if (!a) continue;
    const tan = tr.querySelector("td.odds_tan")?.textContent?.trim() ?? "";
    const scratched = isScratched(tan) || isScratched(tr.textContent ?? "");
    const fuku = tr.querySelector("td.odds_fuku");
    rows.push({
      horse_name: a.textContent?.trim() ?? "",
      number: num(tr.querySelector("td.num")?.textContent),
      waku,
      jockey: tr.querySelector("td.jockey")?.textContent?.replace(/\s+/g, " ").trim() || null,
      win_odds: scratched ? null : num(tan),
      place_odds_min: scratched ? null : num(fuku?.querySelector("span.min")?.textContent),
      place_odds_max: scratched ? null : num(fuku?.querySelector("span.max")?.textContent),
      scratched,
      popularity: null,
    });
  }
  const ranked = rows.filter((r) => r.win_odds != null).sort((x, y) => (x.win_odds as number) - (y.win_odds as number));
  ranked.forEach((r, i) => { r.popularity = i + 1; });
  return rows;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey());

    // 1. ログインした兄弟かどうかを確認
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: auth } = await admin.auth.getUser(token);
    if (!auth?.user) return reply({ error: "ログインしてください" }, 401);
    const { data: player } = await admin.from("players").select("user_id").eq("user_id", auth.user.id).maybeSingle();
    if (!player) return reply({ error: "利用者として登録されていません" }, 403);

    // 2. レースの確認
    const { race_id } = await req.json();
    const { data: race } = await admin.from("races")
      .select("id,name,post_time,odds_cname").eq("id", race_id).maybeSingle();
    if (!race) return reply({ error: "レースが見つかりません" }, 404);
    if (new Date(race.post_time).getTime() <= Date.now()) return reply({ message: "発走時刻を過ぎたため更新しません" });
    if (!race.odds_cname) return reply({ message: "まだオッズが発表されていません" });

    // 3. 1分ルール（取りに行く権利を1回だけ確保）
    const now = new Date();
    const limit = new Date(now.getTime() - COOLDOWN_MINUTES * 60e3).toISOString();
    const { data: claimed, error: claimErr } = await admin.from("races")
      .update({ odds_claimed_at: now.toISOString() })
      .eq("id", race_id)
      .or(`odds_claimed_at.is.null,odds_claimed_at.lt.${limit}`)
      .select("id");
    if (claimErr) throw claimErr;
    if (!claimed?.length) {
      return reply({ message: `前回の取得から${COOLDOWN_MINUTES}分たっていないため、JRAには取りに行きませんでした`, skipped: true });
    }

    // 4. JRAからオッズを取得
    const res = await fetch(JRA_ODDS, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "Mozilla/5.0 (personal use; low-frequency; fukusho-korogashi)",
      },
      body: new URLSearchParams({ cname: race.odds_cname }),
    });
    if (!res.ok) throw new Error(`JRAのページを開けませんでした（${res.status}）`);
    const html = new TextDecoder("shift_jis").decode(await res.arrayBuffer());
    const rows = parseOdds(html);
    if (!rows.length) return reply({ message: "オッズを読み取れませんでした" });

    // 5. 保存
    const { error: upErr } = await admin.from("horses")
      .upsert(rows.map((r) => ({ race_id, ...r })), { onConflict: "race_id,horse_name" });
    if (upErr) throw upErr;
    const fetchedAt = new Date().toISOString();
    await admin.from("races").update({ odds_fetched_at: fetchedAt }).eq("id", race_id);
    return reply({ message: "オッズを更新しました", odds_fetched_at: fetchedAt, count: rows.length });
  } catch (e) {
    return reply({ error: (e as Error)?.message ?? String(e) }, 500);
  }
});
