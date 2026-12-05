// @ts-nocheck
// JRAからの自動取得（Supabase Edge Function：sync）
//
// 動くとき
//   1. 15分ごとの自動実行（Supabaseの定時実行。cron.sql で登録）… x-sync-key で確認
//   2. 画面の「最新に更新」ボタン … ログインした兄弟かどうかを確認
// 取ってくるもの：重賞の出馬表・枠順、特別レース登録馬、当日のオッズ、結果待ちのレースの結果
//
// JRAへのアクセスは3秒以上の間隔をあけ、同時には動かしません。
// 読み取りの内容は scraper/jra.py と同じです。JRAの画面が変わったら両方を直してください。
// ※この関数は「Verify JWT」をオフにして登録します（上の1・2の確認を、この中で行うため）。
import { createClient } from "jsr:@supabase/supabase-js@2";
import { DOMParser } from "jsr:@b-fuze/deno-dom";

const BASE = "https://www.jra.go.jp";
const WAIT_MS = 3000;
const LOCK_MS = 170e3;            // 途中で止まったときに、次が動けるようになるまで
const MANUAL_GAP_MS = 60e3;       // 終わった直後の押し直しでは、JRAに取りに行かない
const ENTRY_GAP_MS = 3 * 3600e3;  // 特別レース登録馬を取りに行く間隔（自動）
const ENTRY_GAP_MANUAL_MS = 15 * 60e3;   // 同（ボタン）
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

function serviceKey() {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  return keys.default ?? Object.values(keys)[0] ?? "";
}

// ---------- ページの取得 ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastAccess = 0;
async function getPage(path, cname, post = true) {
  const wait = WAIT_MS - (Date.now() - lastAccess);
  if (wait > 0) await sleep(wait);
  lastAccess = Date.now();
  const headers = { "User-Agent": "Mozilla/5.0 (personal use; low-frequency; fukusho-korogashi)" };
  const opt = { headers, signal: AbortSignal.timeout(20e3) };
  const res = post
    ? await fetch(BASE + path, { ...opt, method: "POST", body: new URLSearchParams({ cname }) })
    : await fetch(`${BASE}${path}?CNAME=${cname}`, opt);
  if (!res.ok) throw new Error(`JRAのページを開けませんでした（${res.status}）`);
  const html = new TextDecoder("shift_jis").decode(await res.arrayBuffer());
  return new DOMParser().parseFromString(html, "text/html");
}

// ---------- 読み取り ----------
const VENUES = { "01": "札幌", "02": "函館", "03": "福島", "04": "新潟", "05": "東京", "06": "中山", "07": "中京", "08": "京都", "09": "阪神", "10": "小倉" };
const all = (el, sel) => Array.from(el?.querySelectorAll(sel) ?? []);
// 中の文字をつなげる（前後の空白を取り、sep でつなぐ）
function text(el, sep = "") {
  const out = [];
  const walk = (n) => {
    if (n.nodeType === 3) { const s = (n.textContent ?? "").trim(); if (s) out.push(s); }
    else Array.from(n.childNodes ?? []).forEach(walk);
  };
  if (el) walk(el);
  return out.join(sep);
}
const num = (s) => { const m = (s ?? "").replace(/,/g, "").match(/\d+(?:\.\d+)?/); return m ? Number(m[0]) : null; };
const int = (s) => { const v = num(s); return v == null ? null : Math.trunc(v); };
const isScratched = (s) => s.includes("取消") || s.includes("除外");
const attr = (el, name) => el?.getAttribute(name) ?? "";
const gradeOf = (s) => s.replace(/Ⅰ/g, "1").replace(/Ⅱ/g, "2").replace(/Ⅲ/g, "3");
const wakuCell = (tr) => int((attr(tr.querySelector("td.waku img"), "alt").match(/\d/) ?? [])[0]);
const rowOf = (td) => { let e = td.parentElement; while (e && e.tagName !== "TR") e = e.parentElement; return e; };

// レース番号（20桁：場2・年4・回2・日2・R2・日付8）。種類の直後の2桁は「10」か「01」
function raceKey(cname) {
  const m = (cname ?? "").match(/(?:dde|sde|ou)(?:10|01)(\d{20})/);
  return m ? m[1] : null;
}
const keyInfo = (k) => ({
  venue: VENUES[k.slice(0, 2)] ?? k.slice(0, 2),
  race_no: Number(k.slice(10, 12)),
  race_date: `${k.slice(12, 16)}-${k.slice(16, 18)}-${k.slice(18, 20)}`,
});

function parseGradeRaces(doc) {
  const races = [];
  for (const li of all(doc.querySelector("#grade_race"), "ul.grade_race_unit > li")) {
    const a = li.querySelector("div.cell.main a");
    const href = attr(a, "href");
    if (!href.includes("CNAME=")) continue;
    const cname = href.split("CNAME=")[1];
    const id = raceKey(cname);
    if (!id) continue;
    const txt = a.querySelector("span.txt");
    const img = txt?.querySelector("span.grade_icon img");
    const rn = text(txt?.querySelector("span.race_num"));
    const full = text(txt);
    const odds = attr(li.querySelector("div.cell.opt a"), "onclick").match(/'(pw151ou[^']+)'/);
    races.push({
      id, cname,
      odds_cname: odds ? odds[1] : null,
      name: rn && full.startsWith(rn) ? full.slice(rn.length) : full,
      grade: gradeOf(attr(img, "alt")) || "重賞",
      is_jump: attr(img, "src").toLowerCase().includes("jg") || attr(img, "alt").includes("J"),
      ...keyInfo(id),
    });
  }
  return races;
}

function parseEntryList(doc) {
  const races = [];
  for (const a of all(doc, "a")) {
    const m = attr(a, "onclick").match(/'(pw03tde00(\d{2})(\d{2})(\d{2})(\d{2})(\d{8})\/[0-9A-F]+)'/);
    if (!m) continue;
    const img = a.querySelector("span.grade_icon img");
    const src = attr(img, "src").toLowerCase();
    if (!/_(j?g[123])\.png/.test(src)) continue;       // リステッドなどは対象外
    const [, cname, venue, kai, nichi, rno, date] = m;
    const id = `${venue}${date.slice(0, 4)}${kai}${nichi}${rno}${date}`;
    const own = Array.from(a.childNodes).find((n) => n.nodeType === 3);
    races.push({
      id, entry_cname: cname,
      name: (own?.textContent ?? "").trim(),
      grade: gradeOf(attr(img, "alt")),
      is_jump: src.includes("jg"),
      ...keyInfo(id),
    });
  }
  return races;
}

const courseOf = (doc) => {
  const el = doc.querySelector("div.cell.course");
  return el ? text(el).replace("コース：", "") : null;
};

function parseEntry(doc) {
  const course = courseOf(doc);
  let full_gate = null;
  for (const p of all(doc, "p.entry_num")) {
    if (p.textContent.includes("出走可能頭数")) full_gate = int((p.querySelector("span.num") ?? p).textContent);
  }
  const horses = [];
  for (const td of all(doc, "td.horse")) {
    const a = td.querySelector("a");
    if (!a) continue;
    let next = td.nextElementSibling;
    while (next && next.tagName !== "TD") next = next.nextElementSibling;
    horses.push({ horse_name: text(a), number: null, burden_weight: next ? num(next.textContent) : null });
  }
  return { course, full_gate, is_jump: !!course?.includes("障害"), horses };
}

function parseCard(doc, raceDate) {
  const tm = (doc.querySelector("div.cell.time strong")?.textContent ?? "").match(/(\d+)時(\d+)分/);
  const post_time = tm ? `${raceDate}T${tm[1].padStart(2, "0")}:${tm[2].padStart(2, "0")}:00+09:00` : null;
  const course = courseOf(doc);
  const horses = [];
  let waku = null;
  for (const td of all(doc, "td.horse")) {
    const tr = rowOf(td), a = td.querySelector("div.name a");
    if (!tr || !a) continue;
    waku = wakuCell(tr) ?? waku;      // 同じ枠の2頭目は枠のセルがないので、前の値を使う
    const numTd = tr.querySelector("td.num");
    const number = int(numTd?.textContent);
    const age = tr.querySelector("td.jockey p.age"), jockey = tr.querySelector("td.jockey p.jockey");
    horses.push({
      horse_name: text(a),
      number,
      waku: number != null ? waku : null,
      sex_age: age ? text(age).split("/")[0] : null,
      jockey: jockey ? text(jockey, " ") : null,
      win_odds: num(td.querySelector("div.odds span.num")?.textContent),
      popularity: int(td.querySelector("div.odds span.pop_rank")?.textContent),
      scratched: isScratched(td.textContent) || isScratched(numTd?.textContent ?? ""),
    });
  }
  return { post_time, course, is_jump: !!course?.includes("障害"), horses };
}

function parseOdds(doc) {
  const rows = [];
  let waku = null;
  for (const td of all(doc, "td.horse")) {
    const tr = rowOf(td), a = td.querySelector("a");
    if (!tr || !a) continue;
    waku = wakuCell(tr) ?? waku;
    const tan = text(tr.querySelector("td.odds_tan"));
    const scratched = isScratched(tan) || isScratched(tr.textContent);
    const fuku = tr.querySelector("td.odds_fuku"), jockey = tr.querySelector("td.jockey"), age = tr.querySelector("td.age");
    rows.push({
      horse_name: text(a),
      number: int(tr.querySelector("td.num")?.textContent),
      waku,
      sex_age: age ? text(age) : null,
      jockey: jockey ? text(jockey, " ") : null,
      win_odds: scratched ? null : num(tan),
      place_odds_min: scratched ? null : num(fuku?.querySelector("span.min")?.textContent),
      place_odds_max: scratched ? null : num(fuku?.querySelector("span.max")?.textContent),
      scratched,
      popularity: null,
    });
  }
  rows.filter((r) => r.win_odds != null).sort((x, y) => x.win_odds - y.win_odds).forEach((r, i) => { r.popularity = i + 1; });
  return rows;
}

function parseResult(doc) {
  const place_payouts = {};
  for (const line of all(doc.querySelector("div.refund_area li.place"), "div.line")) {
    const n = int(line.querySelector("div.num")?.textContent), y = int(line.querySelector("div.yen")?.textContent);
    if (n != null && y != null) place_payouts[String(n)] = y;
  }
  const scratched = [], top3 = [], places = {};
  for (const td of all(doc, "td.place")) {
    const tr = rowOf(td);
    if (!tr) continue;
    const n = int(tr.querySelector("td.num")?.textContent);
    if (isScratched(td.textContent)) { if (n != null) scratched.push(n); continue; }
    const place = int(td.textContent);
    if (place != null && n != null) places[String(n)] = place;   // 全馬の着順
    if (place == null || place > 3 || n == null) continue;   // 同着があれば4頭以上になることもある
    const jockey = tr.querySelector("td.jockey"), age = tr.querySelector("td.age");
    top3.push({
      place, number: n, waku: wakuCell(tr),
      horse_name: text(tr.querySelector("td.horse a") ?? tr.querySelector("td.horse")),
      jockey: jockey ? text(jockey, " ") : null,
      sex_age: age ? text(age) : null,
      popularity: int(tr.querySelector("td.pop")?.textContent),
      place_payout: place_payouts[String(n)] ?? null,
    });
  }
  let odds_cname = null;
  for (const a of all(doc, "a")) {
    const m = attr(a, "onclick").match(/'(pw151ou[^']+)'/);
    if (m) { odds_cname = m[1]; break; }
  }
  return { place_payouts, scratched, top3, places, odds_cname };
}

// ---------- 取得と保存 ----------
async function run(db, manual, log) {
  const q = async (p) => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
  const errors = [];
  const step = async (name, f) => {    // 1つ失敗しても、残りは続ける
    try { return await f(); } catch (e) { errors.push(`${name}：${e?.message ?? e}`); }
  };
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);   // 日本の日付

  const syncHorses = async (raceId, horses) => {
    if (!horses.length) return;
    const names = new Set(horses.map((h) => h.horse_name));
    const old = await q(db.from("horses").select("horse_name").eq("race_id", raceId));
    for (const o of old) {             // 出走しなくなった馬を消す
      if (!names.has(o.horse_name)) await q(db.from("horses").delete().eq("race_id", raceId).eq("horse_name", o.horse_name));
    }
    await q(db.from("horses").upsert(horses.map((h) => ({ race_id: raceId, ...h })), { onConflict: "race_id,horse_name" }));
  };

  // 1. 出馬表・枠順
  const done = new Set();
  await step("出馬表", async () => {
    const races = parseGradeRaces(await getPage("/JRADB/accessD.html", "pw01dli00/F3")).filter((r) => r.race_date >= today);
    log.push(`出馬表が出ている重賞 ${races.length}レース`);
    for (const r of races) {
      await step(r.name, async () => {
        const info = parseCard(await getPage("/JRADB/accessD.html", r.cname, false), r.race_date);
        if (!info.post_time) return;
        const row = {
          id: r.id, race_date: r.race_date, venue: r.venue, race_no: r.race_no, name: r.name, grade: r.grade,
          post_time: info.post_time, post_time_confirmed: true, course: info.course,
          is_jump: r.is_jump || info.is_jump, card_cname: r.cname, card_fetched_at: new Date().toISOString(),
        };
        if (r.odds_cname) row.odds_cname = r.odds_cname;
        await q(db.from("races").upsert(row, { onConflict: "id" }));
        await syncHorses(r.id, info.horses);
        done.add(r.id);
        log.push(`${r.name} 馬番あり${info.horses.filter((h) => h.number != null).length}頭`);
      });
    }
  });

  // 2. 今日と明日のオッズ（発走前だけ。GⅠなどは前日から発売される）
  await step("オッズ", async () => {
    const tomorrow = new Date(Date.now() + 33 * 3600e3).toISOString().slice(0, 10);
    const races = await q(db.from("races").select("id,name,odds_cname").gte("race_date", today).lte("race_date", tomorrow)
      .gt("post_time", new Date().toISOString()));
    for (const r of races) {
      if (!r.odds_cname) continue;
      await step(r.name, async () => {
        await q(db.from("races").update({ odds_claimed_at: new Date().toISOString() }).eq("id", r.id));
        const rows = parseOdds(await getPage("/JRADB/accessO.html", r.odds_cname));
        if (!rows.length) return;
        await q(db.from("horses").upsert(rows.map((h) => ({ race_id: r.id, ...h })), { onConflict: "race_id,horse_name" }));
        await q(db.from("races").update({ odds_fetched_at: new Date().toISOString() }).eq("id", r.id));
        log.push(`${r.name} オッズ${rows.length}頭`);
      });
    }
  });

  // 3. 結果待ちのレースの結果
  await step("結果", async () => {
    const since = new Date(Date.now() + 9 * 3600e3 - 7 * 86400e3).toISOString().slice(0, 10);
    const limit = new Date(Date.now() - 10 * 60e3).toISOString();
    const races = await q(db.from("races").select("id,name,odds_cname").gte("race_date", since).lt("post_time", limit));
    if (!races.length) return;
    // 結果がまだのレースと、全馬の着順（places）が入っていない自動取得の結果（入れ直す）
    const got = await db.from("results").select("race_id,source,places").in("race_id", races.map((r) => r.id));
    const rowsHave = got.error
      ? await q(db.from("results").select("race_id").in("race_id", races.map((r) => r.id)))   // places の列がまだないとき
      : got.data.filter((x) => x.source === "manual" || x.places);
    const have = new Set(rowsHave.map((x) => x.race_id));
    const waiting = races.filter((r) => !have.has(r.id));
    if (!waiting.length) return;
    const top = new Map(parseGradeRaces(await getPage("/JRADB/accessS.html", "pw01sli00/AF")).map((g) => [g.id, g]));
    for (const r of waiting) {
      const g = top.get(r.id);
      if (!g) continue;
      await step(r.name, async () => {
        const res = parseResult(await getPage("/JRADB/accessS.html", g.cname, false));
        if (!Object.keys(res.place_payouts).length) return;
        const oc = res.odds_cname ?? r.odds_cname;
        if (oc && res.top3.length) {
          try {                              // 確定した単勝オッズ（取れなくても結果は保存する）
            const final = new Map(parseOdds(await getPage("/JRADB/accessO.html", oc)).map((h) => [h.number, h.win_odds]));
            res.top3.forEach((h) => { h.win_odds = final.get(h.number) ?? null; });
          } catch { /* 下で保存 */ }
        }
        const row = {
          race_id: r.id, place_payouts: res.place_payouts, scratched: res.scratched, top3: res.top3, places: res.places,
          source: "auto", manual_outcome: null, manual_payout: null, fetched_at: new Date().toISOString(),
        };
        const up = await db.from("results").upsert(row, { onConflict: "race_id" });
        if (up.error) {                    // places の列がまだないときは、着順なしで保存する
          if (!/places/.test(up.error.message ?? "")) throw new Error(up.error.message);
          const { places, ...rest } = row;
          await q(db.from("results").upsert(rest, { onConflict: "race_id" }));
        }
        log.push(`${r.name} 結果`);
      });
    }
  });

  // 4. 特別レース登録馬（出馬表が出る前の重賞）。1日のうちにほとんど変わらないので間隔をあける
  await step("登録馬", async () => {
    const [s] = await q(db.from("app_settings").select("entry_checked_at").eq("id", 1));
    const gap = manual ? ENTRY_GAP_MANUAL_MS : ENTRY_GAP_MS;
    if (s?.entry_checked_at && Date.now() - new Date(s.entry_checked_at).getTime() < gap) return;
    const races = parseEntryList(await getPage("/JRADB/accessT.html", "pw03trl00/29")).filter((r) => r.race_date >= today && !done.has(r.id));
    const confirmed = new Set(races.length
      ? (await q(db.from("races").select("id").in("id", races.map((r) => r.id)).eq("post_time_confirmed", true))).map((x) => x.id) : []);
    for (const r of races) {
      if (confirmed.has(r.id)) continue;     // 出馬表の情報が入っているレースは上書きしない
      await step(r.name, async () => {
        const info = parseEntry(await getPage("/JRADB/accessT.html", r.entry_cname));
        await q(db.from("races").upsert({
          id: r.id, race_date: r.race_date, venue: r.venue, race_no: r.race_no, name: r.name, grade: r.grade,
          post_time: `${r.race_date}T15:40:00+09:00`, post_time_confirmed: false,    // 発走時刻が分かるまでの仮の値
          course: info.course, full_gate: info.full_gate, is_jump: r.is_jump || info.is_jump,
          entry_fetched_at: new Date().toISOString(),
        }, { onConflict: "id" }));
        await syncHorses(r.id, info.horses);
        log.push(`${r.name} 登録${info.horses.length}頭`);
      });
    }
    await q(db.from("app_settings").update({ entry_checked_at: new Date().toISOString() }).eq("id", 1));
  });
  return errors;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL"), serviceKey());

    // 1. 定時実行か、ログインした兄弟かを確認
    const { data: state, error: stErr } = await db.from("sync_state").select("cron_key,finished_at").eq("id", 1).single();
    if (stErr) throw stErr;
    const key = req.headers.get("x-sync-key");
    const cron = !!key && key === state.cron_key;
    if (!cron) {
      const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
      const { data: auth } = await db.auth.getUser(token);
      if (!auth?.user) return reply({ error: "ログインしてください" }, 401);
      const { data: player } = await db.from("players").select("user_id").eq("user_id", auth.user.id).maybeSingle();
      if (!player) return reply({ error: "利用者として登録されていません" }, 403);
    }
    if (!cron && state.finished_at && Date.now() - new Date(state.finished_at).getTime() < MANUAL_GAP_MS) {
      return reply({ skipped: true, message: "1分以内に取得済みです" });
    }

    // 2. 同時に2つ動かさない（動く権利を1つだけ確保）
    const { data: claimed, error: clErr } = await db.from("sync_state")
      .update({ started_at: new Date().toISOString(), running: true })
      .eq("id", 1)
      .or(`running.eq.false,started_at.lt.${new Date(Date.now() - LOCK_MS).toISOString()}`)
      .select("id");
    if (clErr) throw clErr;
    if (!claimed?.length) return reply({ running: true, message: "いま取得中です" });

    // 3. 取得
    const log = [];
    let errors = [];
    try { errors = await run(db, !cron, log); } catch (e) { errors = [String(e?.message ?? e)]; }
    await db.from("sync_state").update({
      running: false, finished_at: new Date().toISOString(), last_error: errors.length ? errors.join(" / ") : null,
    }).eq("id", 1);
    return reply({ ok: !errors.length, log, errors });
  } catch (e) {
    return reply({ error: e?.message ?? String(e) }, 500);
  }
});
