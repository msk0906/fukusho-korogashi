// 複勝ころがし 画面の動き
// index.html?demo で開くと検証用（デモ）。本番のデータベースにはつながらず、demo.js の見本データを使う
const DEMO = new URLSearchParams(location.search).has("demo") || window.FORCE_DEMO === true;
const { createClient } = DEMO
  ? await import("./demo.js?v=20261210d")
  : await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");

const app = document.getElementById("app");
const tabs = document.getElementById("tabs");
const who = document.getElementById("who");
const logoutBox = document.getElementById("logout");
const help = document.getElementById("help");
const chBadge = document.getElementById("chbadge");
const g1Badge = document.getElementById("g1badge");
const topBar = document.querySelector("header.top");
const cfg = window.APP_CONFIG || {};

if (DEMO) {
  document.title = "【検証用】複勝ころがし";
  document.body.insertAdjacentHTML("afterbegin", `<div class="demo-bar">検証用の画面です（見本データ・本番には保存されません。再読み込みで元に戻ります）</div>`);
} else if (!cfg.SUPABASE_URL || !cfg.SUPABASE_KEY) {
  app.innerHTML = `<section class="card"><p class="error">接続先（config.js）が設定されていません。マニュアルの手順を確認してください。</p></section>`;
  throw new Error("config missing");
}
const sb = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY);
const fx = await import("./fx.js?v=20261210d");

// ---------- 状態 ----------
const S = {
  data: null,
  tab: null,
  pickRace: null,
  draft: {},     // 入力途中の理由（自動更新で消えないように保存）
  sel: {},       // 選択途中の馬番
  fxShown: new Set(), // この画面を開いてから流した演出
  conf: {},      // 選択途中の「自信あり！」
  editing: new Set(), // 提出済みの指名を「変更する」で選び直しているレース
  peek: new Set(),    // 提出済みのまま「出走馬とオッズを見る」を開いているレース
  oddsMsg: {},   // 「オッズ更新」ボタンの結果メッセージ
  naming: false, // 表示名の入力画面を出しているか
  editInit: false, // 初期資金を編集中か
  openHist: new Set(), // 記録画面で開いている行（自動更新で閉じないように）
  gradeFilter: (() => { try { return localStorage.getItem("gradeFilter") || "all"; } catch { return "all"; } })(),  // 記録の絞り込み
  busy: false,
};
const ROLES = ["ani", "otouto"];
const JRA_URL = "https://www.jra.go.jp/";

// ---------- 小さな道具 ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const yen = (n) => Math.round(n ?? 0).toLocaleString("ja-JP") + "円";
const tz = { timeZone: "Asia/Tokyo" };
const hm = (iso) => new Date(iso).toLocaleTimeString("ja-JP", { ...tz, hour: "2-digit", minute: "2-digit" });
// 日付はすべて yyyy/mm/dd(曜) で表示
const WD = "日月火水木金土";
const ymdOf = (d) => { const [y, m, dd] = d.split("-"); return `${y}/${m}/${dd}`; };            // "2026-12-05" → "2026/12/05"
const wdOf = (d) => WD[new Date(`${d}T12:00:00Z`).getUTCDay()];
const odds1 = (v) => (v == null ? "-" : Number(v).toFixed(1));   // オッズは必ず小数1桁（4 → 4.0）
const md = (iso) => { const d = new Date(iso).toLocaleDateString("sv-SE", tz); return `${ymdOf(d)}(${wdOf(d)})`; };
const mdhm = (iso) => `${md(iso)} ${hm(iso)}`;
const now = () => Date.now();
const t = (iso) => new Date(iso).getTime();
// 発走順（同時刻のときはレース番号の順。データベースの並びと同じ）
const raceId = (x) => x.race_id ?? x.id;
const byPost = (a, b) => t(a.post_time) - t(b.post_time) || (raceId(a) < raceId(b) ? -1 : raceId(a) > raceId(b) ? 1 : 0);
const todayJst = () => new Date().toLocaleDateString("sv-SE", tz);   // 例 2026-12-05
// 日にちタブの表示（例 12/5(土)。土曜は青、日曜は赤）
function dayLabel(d) {
  const w = wdOf(d);
  return `${ymdOf(d)}<span class="${w === "土" ? "sat" : w === "日" ? "sun" : ""}">(${w})</span>`;
}

// 枠番が保存されていないときの計算（JRAの枠順の決め方）
function wakuOf(number, field) {
  if (number == null || field <= 0) return null;
  if (field <= 8) return number;
  const base = Math.floor(field / 8), small = 8 - (field % 8);
  if (number <= small * base) return Math.floor((number - 1) / base) + 1;
  return small + Math.floor((number - small * base - 1) / (base + 1)) + 1;
}

async function q(promise) {
  const { data, error } = await promise;
  if (error) throw error;
  return data;
}

function friendly(err) {
  const m = err?.message || String(err);
  if (/row-level security/i.test(m)) return "締め切りを過ぎたため変更できません";
  if (/Failed to fetch|NetworkError/i.test(m)) return "通信できませんでした。電波の良いところでもう一度試してください";
  return m;
}

// ---------- データ ----------
const D = () => S.data;
const player = (role) => D().players.find((p) => p.role === role);
const nameOf = (uid) => D().players.find((p) => p.user_id === uid)?.display_name ?? "?";
const decisionOf = (id) => D().decisions.find((d) => d.race_id === id);
const betOf = (id) => D().bets.find((b) => b.race_id === id);
const picksOf = (id) => D().picks.filter((p) => p.race_id === id);
const statusOf = (id) => D().status.filter((s) => s.race_id === id);
const horsesOf = (id) => D().horses.filter((h) => h.race_id === id).sort((a, b) => (a.number ?? 99) - (b.number ?? 99));
// 馬番の札（枠の色の四角に馬番、横に馬名）
function wakuOfRace(id, n) {
  const h = horsesOf(id).find((x) => x.number === n);
  if (h?.waku) return h.waku;
  const t3 = D().results?.find((x) => x.race_id === id)?.top3?.find((x) => x.number === n);
  if (t3?.waku) return t3.waku;
  const bh = D().betHorses?.find((x) => x.race_id === id && x.number === n);   // 前のレース（出走馬を読み込んでいない）
  if (bh?.waku) return bh.waku;
  const field = horsesOf(id).filter((x) => x.number != null).length;
  return field ? wakuOf(n, field) : null;
}
const horseChip = (id, n) => {
  const w = wakuOfRace(id, n);
  return `<span class="hchip"><span class="no ${w ? `w${w}` : "none"}">${n}</span>${esc(horseName(id, n))}</span>`;
};
const horseName = (id, n) => horsesOf(id).find((h) => h.number === n)?.horse_name
  ?? D().betHorses?.find((h) => h.race_id === id && h.number === n)?.horse_name
  ?? D().results?.find((x) => x.race_id === id)?.top3?.find((h) => h.number === n)?.horse_name ?? "";
// グレードのバッジ（GⅠは青、GⅡは赤、GⅢは緑。障害は「J・GⅠ」など）
function gradeBadge(grade) {
  const m = String(grade ?? "").match(/(J)?.*?G\s*([123])/);
  if (!m) return grade ? `<span class="grade">${esc(grade)}</span>` : "";
  const roman = { 1: "Ⅰ", 2: "Ⅱ", 3: "Ⅲ" }[m[2]];
  return `<span class="grade g${m[2]}">${m[1] ? "J・" : ""}G${roman}</span>`;
}
// 性齢「牡5」→「牡 5歳」、2行目「牡 5歳 ・ 騎手名」
function sexAge(v) {
  const m = String(v ?? "").match(/^(牡|牝|セ|騸)\s*(\d+)/);
  return m ? `${m[1]} ${m[2]}歳` : (v ?? "");
}
const horseSub = (h) => [sexAge(h.sex_age), h.jockey].filter(Boolean).join(" ・ ");
// 残り時間の表示（例「あと 3時間12分」）
function fmtLeft(ms) {
  const d = Math.floor(ms / 86400e3), h = Math.floor((ms % 86400e3) / 3600e3);
  const m = Math.floor((ms % 3600e3) / 60e3), s = Math.floor((ms % 60e3) / 1000);
  if (d) return `${d}日${h}時間`;
  if (h) return `${h}時間${m}分`;
  return `${m}分${s}秒`;
}
// レースのステータス：枠順確定前 → 指名受付中 → 締切間近（1時間前から） → 受付終了 → 結果待ち → 結果確定
function raceStatus(r) {
  if (decisionOf(r.id)?.decision === "excluded") return { cls: "", label: "対象外" };
  if ((D().results || []).some((x) => x.race_id === r.id && x.top3?.length)) return { cls: "", label: "結果確定" };
  const n = now(), dl = t(r.deadline), post = t(r.post_time);
  if (n < dl) {
    if (r.post_time_confirmed === false || !horsesOf(r.id).some((h) => h.number != null)) return { cls: "", label: "枠順確定前" };
    return dl - n < 3600e3 ? { cls: "warn", label: "締切間近" } : { cls: "ok", label: "指名受付中" };
  }
  if (n < post) return { cls: "", label: `受付終了 ・ 発走まで ${fmtLeft(post - n)}` };
  return { cls: "info", label: "結果待ち" };
}
const stTag = (r) => `<span class="st" data-st="${r.id}"></span>`;
const stDot = (r) => `<span class="sdot" data-sdot="${r.id}"></span>`;
// 枠順（馬番）の発表日時。JRA公式FAQ「出馬表はいつごろ発表されるのですか？」のとおり
//  (1) 木曜14時すぎ：桜花賞・皐月賞・天皇賞（春・秋）・オークス・日本ダービー・宝塚記念・菊花賞・ジャパンC・チャンピオンズC（＋2026年のホープフルS）
//  (2) 金曜9時すぎ：フェブラリーS・高松宮記念・大阪杯・NHKマイルC・ヴィクトリアマイル・安田記念・スプリンターズS・秋華賞・エリザベス女王杯・マイルCS・阪神JF・朝日杯FS
//  (3) その他の土日の重賞：金曜10時すぎ（同じ週に(2)のGIがあれば9時すぎ）。月曜の重賞（3日間開催）は土曜10時すぎ
//  有馬記念：木曜18時30分ごろ 公開抽選。年始や代替開催などは異なる場合があります
const DRAW_THU = ["桜花賞", "皐月賞", "天皇賞", "オークス", "優駿牝馬", "日本ダービー", "東京優駿", "宝塚記念", "菊花賞", "ジャパンカップ", "チャンピオンズカップ", "ホープフル"];
const DRAW_FRI9 = ["フェブラリー", "高松宮記念", "大阪杯", "NHKマイル", "ヴィクトリアマイル", "安田記念", "スプリンターズ", "秋華賞", "エリザベス女王杯", "マイルチャンピオンシップ", "阪神ジュベナイルフィリーズ", "朝日杯フューチュリティ"];
const nameHas = (r, list) => list.some((k) => String(r.name ?? "").includes(k));
function shiftDate(d, days) {
  const dt = new Date(`${d}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}
const dayBefore = (d, wd) => shiftDate(d, -((new Date(`${d}T12:00:00Z`).getUTCDay() - wd + 7) % 7 || 7));   // その週の◯曜日（前）
function drawInfo(r) {
  const d = r.race_date;
  const at = (day, time, note = "") => `${ymdOf(day)}(${wdOf(day)}) ${time}${note}`;
  if (String(r.name ?? "").includes("有馬記念")) return at(dayBefore(d, 4), "18:30ごろ", "（公開抽選）");
  if (nameHas(r, DRAW_THU)) return at(dayBefore(d, 4), "14:00すぎ");
  if (nameHas(r, DRAW_FRI9)) return at(dayBefore(d, 5), "9:00すぎ");
  if (wdOf(d) === "月") return at(dayBefore(d, 6), "10:00すぎ");
  const fri = dayBefore(d, 5);
  const g1SameWeek = D().races.some((x) => nameHas(x, DRAW_FRI9) && x.race_date > fri && x.race_date <= shiftDate(fri, 3));
  return at(fri, g1SameWeek ? "9:00すぎ" : "10:00すぎ");
}
// 画面に出すレース名は短く（データベースの正式名称はそのまま）
//  冠名（関西テレビ放送賞・産経賞 など）を外し、ステークス→S、カップ→C、オータムハンデキャップ→AH など
const SPONSORS = ["関西テレビ放送賞", "産経賞", "報知杯", "日刊スポーツ賞", "サンケイスポーツ賞", "フジテレビ賞", "スポーツニッポン賞",
  "中日スポーツ賞", "東京中日スポーツ杯", "テレビ東京杯", "夕刊フジ賞", "毎日放送賞", "読売", "農林水産省賞典", "朝日杯(?=セントライト)",
  "京都新聞杯(?=.+ステークス)", "日本経済新聞社賞", "ラジオ日本賞", "東京新聞杯(?=.+ステークス)",
  "KBS京都賞", "ラジオNIKKEI杯", "テレビ西日本賞", "トヨタ賞", "東海テレビ杯", "サンケイスポーツ杯", "スポーツ報知杯",
  "北海道新聞杯", "デイリー杯(?=クイーン)", "中日新聞社杯", "毎日新聞社杯", "京阪杯(?=.+ステークス)"];
// 英字で始まる放送局などの冠名（MBS賞・KBS京都賞・UHB賞 など）も外す。CBC賞のように名前そのものなら残る（下の2文字ルール）
const SPONSOR_RE = new RegExp(`^(${SPONSORS.join("|")}|[A-Za-z]{2,}[^A-Za-z]{0,3}?[賞杯](?=.+(ステークス|カップ|記念|トロフィー|特別|ハンデキャップ)))`);
function shortName(name) {
  let n = String(name ?? "").trim();
  const cut = n.replace(SPONSOR_RE, "");
  if (cut.length >= 2) n = cut;
  return n
    .replace("アメリカジョッキークラブカップ", "AJCC")
    .replace("ロイヤルカップ", "RC")
    .replace("トロフィー", "T")
    .replace("フューチュリティステークス", "FS")
    .replace("ジュベナイルフィリーズ", "JF")
    .replace("マイルチャンピオンシップ", "マイルCS")
    .replace("オータムハンデキャップ", "AH")
    .replace("ハンデキャップ", "H")
    .replace("ステークス", "S")
    .replace(/カップ$/, "C")
    .replace("カップ", "C");
}
const raceTitle = (r) => `${esc(shortName(r.name))} ${gradeBadge(r.grade)}`;

async function loadAll() {
  const user = (await sb.auth.getUser()).data.user;
  const [players, races, picks, status, decisions, bets, fundRows, settings, results, restarts, corrections, mySettings] = await Promise.all([
    q(sb.from("players").select("*")),
    q(sb.from("races").select("*").order("post_time", { ascending: false }).limit(500)),
    q(sb.from("picks").select("*")),
    q(sb.rpc("submission_status")),
    q(sb.rpc("all_decisions")),
    q(sb.from("bet_settlements").select("*")),
    q(sb.rpc("fund_state")),
    q(sb.from("app_settings").select("*").single()),
    q(sb.from("results").select("*")),   // places（全馬の着順）の列がまだなくても読めるように * で読む
    // 再挑戦の記録（SQLを実行する前でも動くように、読めなければ空にする）
    sb.from("restarts").select("*").then((r) => (r.error ? [] : r.data || []), () => []),
    // 事後入力の確認待ち・利用者ごとの設定（SQLを実行する前は使えないので null）
    sb.from("bet_corrections").select("*").then((r) => (r.error ? null : r.data || []), () => null),
    sb.from("user_settings").select("*").eq("user_id", user.id).then((r) => (r.error ? null : r.data || []), () => null),
  ]);
  const recentIds = races.filter((r) => t(r.post_time) > now() - 15 * 86400e3).map((r) => r.id);
  const horses = recentIds.length ? await q(sb.from("horses").select("*").in("race_id", recentIds)) : [];
  // 購入した馬の名前（転がしの記録に使う。古いレースの分も読む。1回の件数に上限があるので分けて読む）
  const betIds = bets.filter((b) => b.status === "purchased").map((b) => b.race_id);
  const chunks = Array.from({ length: Math.ceil(betIds.length / 40) }, (_, i) => betIds.slice(i * 40, i * 40 + 40));
  const betHorses = (await Promise.all(chunks.map((ids) => q(sb.from("horses").select("race_id,number,horse_name,waku").in("race_id", ids))))).flat();
  S.loadedAt = Date.now();
  S.data = { betHorses, corrections, settingsReady: mySettings !== null,
             my: { effects: true, season: true, start_tab: "auto", ...(mySettings?.[0] ?? {}) },
              uid: user.id, players, races, picks, status, decisions, bets, fund: fundRows[0], settings, horses, results,
             restarts: [...restarts].sort((a, b) => t(a.started_at) - t(b.started_at)) };
  S.data.timeline = fundTimeline();
  S.data.streak = { current: S.data.timeline.streak, at: S.data.timeline.koroAt };
}

// 資金の流れ（挑戦ごと）。グラフ・自己ベスト・これまでの挑戦・何コロ に使う
//  購入ごと：転がし中 = 払戻 ＋（予定額 − 実際に買った額）、端数は貯金へ。返還は数えずに続け、ハズレでコロは0に戻る
function fundTimeline() {
  const rs = D().restarts;
  const bets = D().bets.filter((b) => b.status === "purchased" && b.outcome !== "pending")
    .sort(byPost);
  let rolling = D().settings.initial_amount, savings = 0, streak = 0, ci = 0;
  const points = [{ label: "開始", total: rolling, kind: "start" }];
  const koroAt = {};
  const ledger = [];   // 購入したレースの記録（転がしの記録）
  const newCh = (no, initial, startIso) => ({ no, initial, start: startIso, max: initial, maxAt: startIso, maxKoro: 0, koroFrom: null, koroTo: null, end: null, reason: null, endAmount: null, curFrom: null });
  const challenges = [newCh(1, rolling, null)];
  let best = { total: rolling, at: null }, bestKoro = { n: 0, from: null, to: null }, bestOdds = null;
  const startNext = () => {
    const r = rs[ci], ch = challenges[challenges.length - 1];
    ch.end = r.started_at; ch.reason = r.reason; ch.endAmount = r.ended_amount;
    rolling = r.initial_amount; streak = 0; ci += 1;
    challenges.push(newCh(ci + 1, rolling, r.started_at));
    points.push({ label: `第${ci + 1}回 開始`, total: rolling + savings, kind: "start" });
  };
  for (const b of bets) {
    while (ci < rs.length && t(b.post_time) > t(rs[ci].started_at)) startNext();
    const ch = challenges[challenges.length - 1];
    const fromTotal = rolling + savings;   // このレースの前の資金（グラフで「○円 → ○円」と出す）
    savings += b.fraction || 0;
    rolling = (b.payout ?? 0) + ((b.planned_amount ?? b.actual_amount) - b.actual_amount);
    const before = streak;
    if (b.outcome === "hit") {
      streak += 1;
      if (streak === 1) ch.curFrom = b.post_time;
      const odds = b.actual_amount ? b.payout / b.actual_amount : 0;
      if (!bestOdds || odds > bestOdds.odds) bestOdds = { odds, race_id: b.race_id, number: b.horse_number };
    } else if (b.outcome === "miss") streak = 0;
    koroAt[b.race_id] = streak;
    ledger.push({ bet: b, ch: ch.no, koro: b.outcome === "hit" ? streak : b.outcome === "miss" ? before + 1 : null });
    if (streak > ch.maxKoro) { ch.maxKoro = streak; ch.koroFrom = ch.curFrom; ch.koroTo = b.post_time; }
    if (streak > bestKoro.n) bestKoro = { n: streak, from: ch.curFrom, to: b.post_time };
    const total = rolling + savings;
    if (rolling > ch.max) { ch.max = rolling; ch.maxAt = b.post_time; }
    if (total > best.total) best = { total, at: b.post_time };
    const race = D().races.find((x) => x.id === b.race_id);
    points.push({ label: race ? `${md(race.post_time)} ${shortName(race.name)}` : "", from: fromTotal, total, kind: b.outcome });
  }
  while (ci < rs.length) startNext();
  D().bets.filter((b) => b.status === "purchased" && b.outcome === "pending").sort(byPost)
    .forEach((b) => ledger.push({ bet: b, ch: challenges.length, koro: streak + 1 }));
  return { ledger, points, challenges, streak, koroAt, best, bestKoro, bestOdds };
}

// 3着以内の馬（レース結果）
function top3Block(raceId) {
  const res = (D().results || []).find((x) => x.race_id === raceId);
  if (!res?.top3?.length) return "";
  const rows = res.top3.map((h) => `
    <div class="t3row">
      <span class="pl p${h.place}">${h.place}着</span>
      <span class="no ${h.waku ? `w${h.waku}` : ""}">${h.number}</span>
      <span><span class="hn">${esc(h.horse_name)}</span><small>${esc([horseSub({ ...h, sex_age: h.sex_age ?? horsesOf(raceId).find((x) => x.number === h.number)?.sex_age }), h.popularity ? `${h.popularity}番人気` : ""].filter(Boolean).join(" ・ "))}</small></span>
      <span class="od">単 ${odds1(h.win_odds)}<small>複 ${h.place_payout != null ? (h.place_payout / 100).toFixed(1) : "-"}</small></span>
    </div>`).join("");
  return `<div class="top3"><div class="muted">レース結果（3着以内）</div>${rows}</div>`;
}

// ---------- 起動・ログイン ----------
async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return showLogin();
  try {
    await loadAll();
  } catch (e) {
    if (/利用者として登録されていません/.test(e.message || "")) return showNotPlayer();
    app.innerHTML = `<section class="card"><p class="error">${esc(friendly(e))}</p><button data-act="reload">もう一度読み込む</button></section>`;
    return;
  }
  const me = D().players.find((p) => p.user_id === D().uid);
  if (!me) return showNotPlayer();
  who.innerHTML = `<button class="name" data-act="rename" title="設定">${esc(me.display_name)}</button>`;
  if (me.name_set === false) return showNameSetup(false);   // 初回ログイン：表示名を決める
  tabs.hidden = false;
  const st = D().my.start_tab === "result" ? "reveal" : D().my.start_tab;   // 「結果」は「発表」にまとめた
  if (!S.tab) S.tab = ["pick", "reveal", "record"].includes(st) ? st : defaultTab();
  S.fxShown.clear();
  render();
}

// 設定画面（右上の名前を押すと開く。利用者ごとに保存）
function showSettings(msg = "") {
  S.naming = true;
  tabs.hidden = true;
  const me = D().players.find((p) => p.user_id === D().uid), my = D().my, off = D().settingsReady ? "" : "disabled";
  const sw = (key, label, sub) => `<div class="set"><div>${label}<small>${sub}</small></div><button class="sw" role="switch" aria-checked="${my[key]}" aria-label="${label}" data-act="setsw" data-id="${key}" ${off}></button></div>`;
  app.innerHTML = `
    <section class="card">
      <h2>設定</h2>
      <div class="set"><div>表示名<small>${esc(me?.display_name)}</small></div><button data-act="editname">変更</button></div>
      ${sw("effects", "全画面の演出", "意見一致・的中・ハズレなど")}
      ${sw("season", "季節の飾り", "ヘッダーの雪など")}
      <div class="set"><div>最初に開く画面</div><select id="starttab" data-act="starttab" aria-label="最初に開く画面" ${off}>${[["auto", "おまかせ"], ["pick", "指名"], ["reveal", "発表"], ["record", "記録"]].map(([k, l]) => `<option value="${k}" ${(my.start_tab === "result" ? "reveal" : my.start_tab) === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div class="set"><div>この端末からログアウト</div><button class="danger" data-act="logout">ログアウト</button></div>
      <p class="error" id="serr">${esc(msg)}</p>
      <button data-act="closeset" style="width:100%">閉じる</button>
      <p class="muted">${off ? "表示名以外の設定は、データベースの更新のあとで使えます。" : "あなただけの設定です。スマホを替えても引き継がれます"}</p>
    </section>`;
}
async function saveSetting(key, value) {
  if (S.busy) return;
  S.busy = true;
  let msg = "";
  try {
    const { effects, season, start_tab } = { ...D().my, [key]: value };
    await q(sb.from("user_settings").upsert({ user_id: D().uid, effects, season, start_tab }, { onConflict: "user_id" }));
    D().my[key] = value;
  } catch (e) {
    msg = friendly(e);
  }
  S.busy = false;
  if (S.naming) showSettings(msg);
}

// 表示名を決める画面（初回ログイン時、または右上の名前をタップしたとき）
function showNameSetup(canCancel) {
  S.naming = true;
  tabs.hidden = true;
  const me = D().players.find((p) => p.user_id === D().uid);
  app.innerHTML = `
    <section class="card">
      <h2>${canCancel ? "表示名を変更" : "表示名を決めてください"}</h2>
      <p class="muted">提出状況や発表画面で、相手にこの名前で表示されます。${canCancel ? "" : "あとから右上の名前をタップして変更できます。"}</p>
      <label class="field">表示名（1〜10文字）
        <input id="dname" type="text" maxlength="10" value="${esc(me?.name_set ? me.display_name : "")}" placeholder="例：まさき">
      </label>
      <p class="error" id="nerr"></p>
      <div class="row">
        <button class="primary" data-act="savename">決定</button>
        ${canCancel ? `<button data-act="cancelname">やめる</button>` : ""}
      </div>
    </section>`;
}

function showLogin(msg = "") {
  tabs.hidden = true;
  who.textContent = "";
  logoutBox.textContent = "";
  chBadge.hidden = true;
  app.innerHTML = `
    <section class="card">
      <h2>ログイン</h2>
      <p class="muted">一度ログインすると、次回からはURLを開くだけで使えます。</p>
      <label class="field">メールアドレス<input id="email" type="email" autocomplete="username"></label>
      <label class="field">パスワード<input id="pw" type="password" autocomplete="current-password"></label>
      <p class="error">${esc(msg)}</p>
      <button class="primary" data-act="login" style="width:100%">ログイン</button>
    </section>`;
}

function showNotPlayer() {
  tabs.hidden = true;
  app.innerHTML = `<section class="card"><p class="error">このアカウントは利用者として登録されていません。マニュアルの「利用者の登録」を確認してください。</p><button data-act="logout">ログアウト</button></section>`;
}

function defaultTab() {
  const open = openRaces();
  if ((D().corrections || []).some((c) => c.requested_by !== D().uid)) return "reveal";
  if (open.some((r) => decisionOf(r.id)?.decision !== "excluded" && !picksOf(r.id).some((p) => p.user_id === D().uid))) return "pick";
  if (resultRaces().some(needsAction)) return "reveal";
  if (open.length) return "pick";
  if (revealRaces().length || resultRaces().length) return "reveal";
  return "record";
}

// ---------- 画面の振り分け ----------
function render() {
  if (S.naming) return;
  const hg = document.getElementById("helpgoal");   // 使い方の目標金額を設定に合わせる
  if (hg && D()?.settings?.goal_amount) hg.textContent = yen(D().settings.goal_amount);
  tabs.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.tab === S.tab));
  // やることがあるタブに赤い点
  tabs.querySelector('[data-tab="pick"]')?.classList.toggle("todo", pickTodo());
  tabs.querySelector('[data-tab="reveal"]')?.classList.toggle("todo", revealTodo());
  const chNo = D()?.timeline?.challenges?.length || 1;   // ヘッダーの「n回目の挑戦中！」
  chBadge.textContent = chNo === 1 ? "初挑戦中！" : `${chNo}回目の挑戦中！`;
  chBadge.hidden = false;
  // 季節の着せ替え（最初の1回だけ）と、G1の日の金色ヘッダー
  const season = topBar.querySelector(".fx-season");
  if (!D().my.season) season?.remove();
  else if (!season) topBar.insertAdjacentHTML("afterbegin", fx.seasonLayer(Number(todayJst().slice(5, 7))));
  const g1 = D().races.filter((r) => r.race_date === todayJst() && gradeNo(r.grade) === "1").sort(byPost);
  topBar.classList.toggle("g1day", g1.length > 0);
  g1Badge.hidden = !g1.length;
  g1Badge.textContent = g1.length ? `本日GⅠ ${g1.map((r) => shortName(r.name)).join("・")}` : "";
  if (S.tab === "pick") app.innerHTML = renderPick();
  else if (S.tab === "reveal") { app.innerHTML = renderReveal(); fillPreviews(); }
  else app.innerHTML = renderRecord();
  tick();
  maybeFx();
}

// ---------- 演出：発表・記録を開くたびに、1つずつ流す ----------
//  発表 … 発表中のレースの意見一致／割れた　　記録 … 最新のレース結果（7日以内）・目標達成
//  まだ見ていないレース結果は、どの画面でも一度だけ流す。S.fxShown は今回開いてから流したもの
function maybeFx() {
  if (fx.fxOpen() || S.naming || !help.hidden || !D().my.effects) return;
  const f = D().fund, goal = D().settings.goal_amount, total = f.rolling + f.savings;
  const chs = D().timeline.challenges, ch = chs[chs.length - 1];
  const settled = D().bets.filter((b) => b.status === "purchased" && ["hit", "miss", "refund"].includes(b.outcome)).sort(byPost);
  // レース結果の演出は「発表」タブを開いたときだけ（まだ見ていないもの）
  const done = S.tab !== "reveal" ? [] : settled.filter((b) => !S.fxShown.has(`res:${b.race_id}`)
    && t(b.post_time) > now() - 3 * 86400e3 && !fx.seen(`res:${b.race_id}`));
  if (done.length) {
    const b = done[0];
    fx.markSeen(`res:${b.race_id}`);
    S.fxShown.add(`res:${b.race_id}`);
    return playResult(b, maybeFx);
  }
  const goalKey = `goal:${chs.length}:${goal}`;
  if (f.purchases > 0 && total >= goal && !S.fxShown.has(goalKey) && (S.tab === "record" || !fx.seen(goalKey))) {
    fx.markSeen(goalKey);
    S.fxShown.add(goalKey);
    const first = D().bets.filter((b) => b.status === "purchased" && (!ch.start || t(b.post_time) > t(ch.start)))
      .sort((a, b) => t(a.post_time) - t(b.post_time))[0];
    const from = ch.start ? t(ch.start) : first ? t(first.post_time) : now();
    return fx.playGoal({ chNo: chs.length, amount: total, goal, maxKoro: ch.maxKoro,
                         days: Math.max(1, Math.ceil((now() - from) / 86400e3)) }, maybeFx);
  }
}
// レース結果の演出（的中・ハズレ・返還）
function playResult(b, done) {
  const r = D().races.find((x) => x.id === b.race_id);
  const info = { title: esc(shortName(r?.name ?? "")), number: b.horse_number, horse: esc(horseName(b.race_id, b.horse_number)) };
  if (b.outcome === "miss") return fx.playMiss(info, done);
  if (b.outcome === "refund") return fx.playRefund({ ...info, amount: b.payout ?? b.actual_amount }, done);
  const res = (D().results || []).find((x) => x.race_id === b.race_id);
  const top = res?.top3?.find((h) => h.number === b.horse_number);
  const per100 = res?.place_payouts?.[b.horse_number] ?? top?.place_payout;
  const odds = per100 ? per100 / 100 : b.actual_amount ? b.payout / b.actual_amount : null;
  return fx.playHit({ ...info, rank: top?.place ?? null, odds, stake: b.actual_amount, payout: b.payout,
                      koro: D().streak.at[b.race_id] || 0 }, done);
}
// 「結果発表」ボタンで流す演出：意見一致／割れた（演出がオフ、または該当しないときは何も流さない）
//  一致 → 炎の演出、それ以外（割れた・見送る・未提出・取消）→ 二人の指名と理由を出す
function playAnnounce(r, done) {
  if (!D().my.effects) return done();
  try {
    const d = decisionOf(r.id);
    const title = esc(shortName(r.name));
    if (d.decision === "match") {
      return fx.playMatch({ title, number: d.horse_number, horse: esc(horseName(r.id, d.horse_number) || "") }, done);
    }
    const lines = ROLES.map((role) => {
      const p = player(role);
      if (!p) return "";
      const pk = picksOf(r.id).find((x) => x.user_id === p.user_id);
      const head = !pk ? "未提出" : pk.horse_number == null ? "今回は見送る" : `${horseChip(r.id, pk.horse_number)}${pk.confident ? CONF_TAG : ""}`;
      return `<div class="fx-pk">${esc(p.display_name)}：${head}</div>`;
    }).join("");
    const nums = picksOf(r.id).map((p) => p.horse_number);
    const split = nums.length === 2 && nums.every((n) => n != null) && nums[0] !== nums[1];
    const note = String(d.note ?? "").replace(/^指名が違うため見送り（[^）]*）/, "").replace(/（資金は持ち越し）$/, "");
    return fx.playSplit({ title, lines, head: split ? "意見が割れた…" : "今回は見送り", note: `${note ? `${esc(note)}<br>` : ""}資金は持ち越し` }, done);
  } catch (e) {
    console.error(e);
    done();
  }
}
if (DEMO) window.__fx = fx;   // 検証用：演出をその場で再生できるように

// ---------- 1. 指名画面 ----------
function openRaces() {
  return D().races.filter((r) => t(r.deadline) > now() && !decisionOf(r.id)?.revealed).sort(byPost);
}

// 指名タブのいちばん上：まとめて読み込み直すボタン
const refreshBar = () => `<div class="refresh-bar"><span class="muted">最終更新 ${S.loadedAt ? mdhm(new Date(S.loadedAt).toISOString()) : "-"}</span><button class="small" data-act="refreshall">${S.refreshing ? "更新中…" : "↻ 最新に更新"}</button></div>`;

// 「自信あり！」（押している途中の状態がなければ、提出済みの内容）
const CONF_TAG = ` <span class="conf-tag">👍 自信あり！</span>`;
const confOf = (id) => S.conf[id] ?? !!picksOf(id).find((p) => p.user_id === D().uid)?.confident;
const submitLabel = (n, conf, again) => (n == null ? "馬を選んで提出" : `${n}番${conf ? "・自信あり！" : ""}で提出${again ? "し直す" : ""}`);
const myPick = (id) => picksOf(id).find((p) => p.user_id === D().uid);
// 「変更する」を押した状態をやめる（選びかけの内容も捨てる）
const endEdit = (id) => { S.editing.delete(id); delete S.conf[id]; delete S.sel[id]; delete S.draft[id]; };
// 指名を保存する。データベースに「自信あり！」の列がまだないときも、指名だけは保存する
async function savePick(row) {
  const up = (x) => sb.from("picks").upsert(x, { onConflict: "race_id,user_id" });
  const res = await up(row);
  if (!res.error) return;
  if (!/confident/.test(res.error.message ?? "")) return q(Promise.resolve(res));
  const { confident, ...rest } = row;
  await q(up(rest));
  if (confident) alert("指名は提出しましたが、「自信あり！」は保存できませんでした。データベースの更新が必要です。");
}

function renderPick() {
  const open = openRaces();
  if (!open.length) {
    return `${refreshBar()}<section class="card"><p>いま指名できるレースはありません。</p>
      <p class="muted">週末の重賞は金曜の夜に自動で登録されます。結果は「発表」「記録」で見られます。</p></section>`;
  }
  // 日にち → 競馬場 → レース の順に選ぶ
  const dates = [...new Set(open.map((x) => x.race_date))];
  // 最初に開いたときは今日の日付（今日のレースがなければ一番近い日）
  if (!dates.includes(S.pickDate)) S.pickDate = dates.includes(todayJst()) ? todayJst() : dates.find((d) => d >= todayJst()) ?? dates[0];
  const ofDate = open.filter((x) => x.race_date === S.pickDate);
  const venues = [...new Set(ofDate.map((x) => x.venue))];
  if (!venues.includes(S.pickVenue)) S.pickVenue = venues[0];
  const ofVenue = ofDate.filter((x) => x.venue === S.pickVenue);
  if (!ofVenue.some((x) => x.id === S.pickRace)) S.pickRace = ofVenue[0].id;
  const r = ofVenue.find((x) => x.id === S.pickRace);
  const notMine = (x) => x.post_time_confirmed !== false && decisionOf(x.id)?.decision !== "excluded"
    && !picksOf(x.id).some((p) => p.user_id === D().uid) && horsesOf(x.id).some((h) => h.number != null);
  const chips = open.length > 1 ? `
    <div class="datetabs">${dates.map((d) => `<button class="${d === S.pickDate ? "on" : ""}" data-act="pickdate" data-id="${d}">${dayLabel(d)}</button>`).join("")}</div>
    <div class="chips">${venues.map((v) => `<button class="chip ${v === S.pickVenue ? "on" : ""}" data-act="pickvenue" data-id="${esc(v)}">${esc(v)}${ofDate.filter((x) => x.venue === v).some(notMine) ? `<span class="dot" title="未提出"></span>` : ""}</button>`).join("")}</div>
    ${ofVenue.length > 1 ? `<div class="chips">${ofVenue.map((x) => `<button class="chip ${x.id === r.id ? "on" : ""}" data-act="pickrace" data-id="${x.id}">${stDot(x)}${x.race_no}R ${esc(shortName(x.name))}${notMine(x) ? `<span class="dot" title="未提出"></span>` : ""}</button>`).join("")}</div>` : ""}`
    : "";
  const confirmed = r.post_time_confirmed !== false;

  const dec = decisionOf(r.id);
  const hs = horsesOf(r.id);
  const numbered = hs.filter((h) => h.number != null);
  const field = numbered.filter((h) => !h.scratched).length;
  const mine = picksOf(r.id).find((p) => p.user_id === D().uid);
  const st = statusOf(r.id);
  const badges = ROLES.map((role) => {
    const p = player(role);
    if (!p) return "";
    const s = st.find((x) => x.role === role);
    const done = s?.submitted;
    const hot = done && (p.user_id === D().uid ? mine?.confident : s.confident);
    return `<span class="badge ${hot ? "hot" : done ? "ok" : ""}">${esc(p.display_name)} ${done ? "提出済み" : "まだ"}${hot ? ` <span role="img" aria-label="自信あり">👍</span>` : ""}</span>`;
  }).join("");

  // 相手が提出済みで自分がまだのとき（相手の馬番は出さない）
  const other = ROLES.map(player).find((p) => p && p.user_id !== D().uid);
  const otherDone = other && st.find((s) => s.role === other.role)?.submitted;
  const nudge = otherDone && !mine && dec?.decision !== "excluded" && numbered.length
    ? `<div class="nudge"><svg width="34" height="28" viewBox="0 0 60 50" aria-hidden="true"><path d="M34 20 L44 7 L50 10 L42 26 Z" fill="#BA7517"/><ellipse cx="50" cy="12" rx="7" ry="4.2" transform="rotate(25 50 12)" fill="#BA7517"/><path d="M44 7 L45 1 L48 6 Z" fill="#854F0B"/><path d="M34 19 Q38 10 44 6 L42 11 Q38 15 36 21 Z" fill="#633806"/><circle cx="49" cy="10" r="1.1" fill="#2C2C2A"/><ellipse cx="25" cy="30" rx="15" ry="8" fill="#BA7517"/></svg>
        <span><b>${esc(other.display_name)}は指名を出しました。</b><br>あとはあなただけ！</span></div>`
    : "";

  let body = "";
  if (dec?.decision === "excluded") {
    body = `<div class="box gray"><b>対象外</b><br>${esc(dec.note)}</div>`;
  } else if (!numbered.length || !confirmed) {
    body = `<div class="box gray">${hs.length ? `<span class="st-inline">${stTag(r)}</span>出走予定馬（${confirmed ? "" : "特別登録 "}${hs.length}頭${r.full_gate ? ` ／ フルゲート ${r.full_gate}頭` : ""}）` : "馬番はまだ発表されていません。"}<br>
      <span class="muted">指名は、枠順（馬番）がこのアプリに反映されてからできます（このレースの枠順の発表は ${drawInfo(r)}。反映は発表の15〜30分ほど後）。</span></div>
      ${hs.length ? `<div class="entries">${hs.map((h) => `<div class="erow"><span class="no none">－</span><span><span class="hn">${esc(h.horse_name)}</span><small>${esc(horseSub(h))}</small></span></div>`).join("")}</div>
        ${hs.some((h) => h.jockey) ? "" : `<p class="muted">騎手・性別・馬齢は、木曜の出馬表の発表後に表示されます。</p>`}` : ""}`;
  } else {
    const selected = S.sel[r.id] !== undefined ? S.sel[r.id] : mine?.horse_number ?? null;
    const reason = S.draft[r.id] !== undefined ? S.draft[r.id] : mine?.reason ?? "";
    const conf = confOf(r.id);
    const rows = numbered.map((h) => {
      const on = selected === h.number;
      const waku = h.waku ?? wakuOf(h.number, numbered.length);
      const sub = [horseSub(h), h.scratched ? "取消・除外" : ""].filter(Boolean).join(" ・ ");
      const place = h.place_odds_min != null ? `複 ${odds1(h.place_odds_min)}-${odds1(h.place_odds_max)}` : "";
      return `<label class="horse ${on ? "sel" : ""} ${h.scratched ? "scr" : ""}">
        <input type="radio" name="hn" value="${h.number}" data-act="sel" data-id="${r.id}" ${on ? "checked" : ""} ${h.scratched ? "disabled" : ""}>
        <span class="no ${waku ? `w${waku}` : ""}" title="${waku ? `${waku}枠` : ""}">${h.number}</span>
        <span><span class="hn">${esc(h.horse_name)}${!h.scratched && Number(h.place_odds_min) === 1 ? `<span class="warn-tag">複勝1.0倍：当たっても増えないことがあります</span>` : ""}</span><small>${esc(sub)}</small></span>
        <span class="od">${odds1(h.win_odds)}<small>${place}</small></span>
      </label>`;
    }).join("");
    const mineHead = mine ? (mine.horse_number == null ? "今回は見送る" : `${horseChip(r.id, mine.horse_number)}${mine.confident ? CONF_TAG : ""}`) : "";
    const editing = mine && S.editing.has(r.id);
    const canRefresh = !!r.odds_cname && t(r.post_time) > now();   // 前日発売のレースも押せる
    const oddsNotice = `
      <div class="notice">
        <div class="odds-line">
          <span>オッズ取得：${r.odds_fetched_at ? mdhm(r.odds_fetched_at) : "まだ"}</span>
          ${canRefresh ? `<button class="small" data-act="refreshodds" data-id="${r.id}">オッズ更新</button>` : ""}
        </div>
        ${S.oddsMsg[r.id] ? `<div>${esc(S.oddsMsg[r.id])}</div>` : ""}
        最新のオッズは<a href="${JRA_URL}" target="_blank" rel="noopener">JRA公式サイト</a>で確認してください
      </div>
      <div class="horse muted" style="cursor:default"><span></span><span>馬番</span><span>馬名 / 性齢・騎手</span><span class="od">単勝<small>複勝</small></span></div>`;
    if (mine && !editing) {
      // 提出済み：内容をまとめて見せ、「変更する」を押したときだけ選び直せる
      const peek = S.peek.has(r.id);
      body = `
        <div class="submitted">
          <div class="sm-l">あなたの提出</div>
          <div class="sm-h">${mineHead}</div>
          ${mine.reason ? `<div class="sm-r">理由：${esc(mine.reason)}</div>` : ""}
        </div>
        <button class="primary" style="width:100%;margin-top:10px" data-act="editpick" data-id="${r.id}">変更する</button>
        <p class="muted" style="margin:6px 0 0">締め切り（${hm(r.deadline)}）までは何度でも変更できます。二人の指名は締め切りの時刻に公開されます</p>
        <button class="linkbtn" data-act="peek" data-id="${r.id}">${peek ? "出走馬とオッズを閉じる" : "出走馬とオッズを見る"}</button>
        ${peek ? `${oddsNotice}<div class="peek">${rows}</div>` : ""}`;
    } else {
      body = `
        ${editing ? `<div class="editing">変更中：今の提出は ${mineHead} です</div>` : ""}
        ${oddsNotice}
        ${rows}
        <label class="field">理由（必須・相手が納得できるように短く）
          <textarea id="reason" data-id="${r.id}" maxlength="200">${esc(reason)}</textarea>
        </label>
        <button type="button" class="conf ${conf ? "on" : ""}" data-act="conf" data-id="${r.id}" aria-pressed="${conf}">${fx.flamesSvg()}<span class="conf-in"><span class="conf-thumb" aria-hidden="true">👍</span><span>自信あり！</span><span class="conf-st" aria-hidden="true">${conf ? "ON" : "OFF"}</span></span></button>
        <p class="error" id="perr"></p>
        <div class="row">
          <button class="primary" data-act="submit" data-id="${r.id}">${submitLabel(selected, conf, !!mine)}</button>
          <button data-act="skip" data-id="${r.id}">今回は見送る</button>
        </div>
        ${editing ? `<button style="width:100%;margin-top:8px" data-act="editcancel" data-id="${r.id}">変更をやめる</button>` : ""}`;
    }
  }

  return `${refreshBar()}${chips}
    <section class="card">
      <h2>${raceTitle(r)} ${stTag(r)}</h2>
      ${numbered.length && confirmed ? "" : `<div class="muted">枠順の発表 ${drawInfo(r)}</div>`}
      <div class="muted">${md(r.post_time)} ${esc(r.venue)}${r.race_no}R ・ 発走 ${confirmed ? hm(r.post_time) : "未定"}${field && confirmed ? ` ・ ${field}頭` : ""}${r.course ? ` ・ ${esc(r.course)}` : ""}</div>
      ${confirmed
        ? `<div class="deadline">締め切り ${hm(r.deadline)} まで <span class="cd" data-to="${r.deadline}"></span></div>
           <div class="status">${badges}</div>${nudge}`
        : `<div class="box gray" style="margin-top:8px">締め切り：出馬表の発表後に確定します（当日15時）</div>`}
      ${body}
    </section>`;
}

// ---------- 2. 発表画面 ----------
function revealRaces() {
  return D().races.filter((r) => {
    const d = decisionOf(r.id);
    const b = betOf(r.id);
    // まだ「結果発表」を押していないレースと、見送りになったレース（発走まで）。一致したレースは公開後 resultRaces で扱い、終わったレースは「記録」へ
    if (!d?.revealed) return false;
    if (!announced(r.id)) return r.race_date >= todayJst() || t(r.post_time) > now() - 86400e3;
    return d.decision !== "match" && t(r.post_time) > now();
  }).sort((a, b) => byPost(a, b));
}

// 「結果発表」を押したか（スマホごとに覚える）。結果が出たレースは押さなくても見られる
const announced = (id) => fx.seen(`ann:${id}`) || (D().results || []).some((x) => x.race_id === id);
// 締め切り前で、指名できる（枠順が出た）レース
function waitingRaces() {
  return openRaces().filter((r) => r.post_time_confirmed !== false && decisionOf(r.id)?.decision !== "excluded"
    && horsesOf(r.id).some((h) => h.number != null));
}

function needsAction(r) {
  const d = decisionOf(r.id);
  const b = betOf(r.id);
  return (d?.decision === "match" && !b) || b?.outcome === "pending";
}

// 一致して、まだ購入を記録していない（相手の確認待ちを除く）
const buyWaiting = (r) => decisionOf(r.id)?.decision === "match" && !betOf(r.id) && !waitingFix(r.id);
// 「発表」で自分がやることがあるか（タブの赤い点）
function revealTodo() {
  return revealRaces().some((r) => !announced(r.id)) || resultRaces().some(buyWaiting)
    || (D().corrections || []).some((c) => c.requested_by !== D().uid);
}
// 「指名」で自分がまだ指名していないレースがあるか（タブの赤い点）
const pickTodo = () => waitingRaces().some((r) => !picksOf(r.id).some((p) => p.user_id === D().uid));

// 発表待ち → 発表 → 購入 → 結果 の進み具合
function stepsBar(r) {
  const d = decisionOf(r.id), b = betOf(r.id);
  let cur = 0, skip = false;
  if (!d?.revealed || t(r.deadline) > now()) cur = 0;
  else if (!announced(r.id)) cur = 1;
  else if (d.decision !== "match" || b?.status === "not_purchased") { cur = 2; skip = true; }
  else if (!b) cur = 2;
  else if (b.outcome === "pending") cur = 3;
  else cur = 4;
  const labels = ["発表待ち", "発表", skip ? (d.decision === "match" ? "購入なし" : "見送り") : "購入", "結果"];
  return `<div class="prog">${labels.map((l, i) => {
    const cls = skip && i === 2 ? "skip" : skip && i > 2 ? (resultOf(r.id) ? "done" : "") : i < cur ? "done" : i === cur ? "now" : "";
    return `<span class="${cls}">${l}</span>`;
  }).join("")}</div>`;
}

// ---------- 今週のレース ----------
// 土・日・月（祝日）の開催をひとまとまりにする。まとまりの名前は、その週末の土曜の日付
//  （平日の開催はめったにない。火・水は前の週末、木・金（祝日）は次の週末のまとまりに入れる）
function weekKey(d) {
  const shift = { 6: 0, 0: -1, 1: -2, 2: -3, 3: -4, 4: 2, 5: 1 }[new Date(`${d}T12:00:00Z`).getUTCDay()];
  return shiftDate(d, shift);
}
// いま表示する週：最後の開催日がまだ終わっていない、いちばん早いまとまり（最後の開催日の翌日に次へ入れ替わる）
function currentWeek() {
  const today = todayJst(), last = {};
  for (const r of D().races) {
    const k = weekKey(r.race_date);
    if (!last[k] || r.race_date > last[k]) last[k] = r.race_date;
  }
  const k = Object.keys(last).filter((x) => last[x] >= today).sort()[0];
  return k ? { key: k, last: last[k] } : null;
}
const shortDay = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}(${wdOf(d)})`;
// 今週のレースの並び（上ほど優先）：
//  0 まだ指名していない締め切り前 → 1 買って結果待ち → 2 指名済みの締め切り前 → 3 見送り・買わなかった（結果待ち） → 4 結果が出た
function weekRank(r) {
  const d = decisionOf(r.id), b = betOf(r.id);
  if (!d?.revealed || t(r.deadline) > now()) return myPick(r.id) ? 2 : 0;
  if (resultOf(r.id)) return 4;
  if (b?.status === "purchased") return 1;
  return 3;
}
// 同じ順位の中：先のものは時間が近い順、結果が出たものは新しい順
const weekOrder = (a, b) => (weekRank(a) === 4 ? byPost(b, a)
  : weekRank(a) === 0 || weekRank(a) === 2 ? t(a.deadline) - t(b.deadline) || byPost(a, b) : byPost(a, b));

// 発表画面：今週のレースを、一致・見送りに関係なく日付ごとに残す。やることがあるレースは上に
function renderReveal() {
  const res = resultRaces(), wait = waitingRaces();
  const top = unrecordedNotice(res) + correctionNotice() + sameDayNotice(res);
  const closed = revealRaces().filter((r) => !announced(r.id)).sort(byPost);
  // 今やること：購入待ち（発走が近い順）→ 結果発表 → 相手の入力の確認
  const todo = res.filter((r) => buyWaiting(r) || waitingFix(r.id)).sort(byPost);
  const busy = new Set([...closed, ...todo].map((r) => r.id));
  const wk = currentWeek();
  const inWeek = (r) => wk && weekKey(r.race_date) === wk.key;
  // 今週のレース：指名できる締め切り前のレースと、公開済みのレース（対象外は出さない）
  const week = D().races.filter((r) => !busy.has(r.id) && (wait.some((x) => x.id === r.id)
    || (inWeek(r) && decisionOf(r.id)?.revealed && decisionOf(r.id)?.decision !== "excluded" && announced(r.id))))
    .sort((a, b) => (weekRank(a) - weekRank(b)) || weekOrder(a, b));
  const buys = todo.filter((r) => !waitingFix(r.id)), fixes = todo.filter((r) => waitingFix(r.id));
  const todoHtml = closed.length || todo.length
    ? `<div class="grplbl">今やること</div>${buys.map(resultCard).join("")}${closed.map(renderAnnounceCard).join("")}${fixes.map(resultCard).join("")}` : "";
  const days = [...new Set(D().races.filter(inWeek).map((r) => r.race_date))].sort();
  const weekHead = wk ? `<div class="grplbl">今週のレース</div>
    <p class="muted wknote">${days.map(shortDay).join("・")} ・ ${shortDay(shiftDate(wk.last, 1))}に次の週へ入れ替わります</p>` : "";
  if (!week.length) {
    return `${top}${todoHtml}${weekHead}<section class="card"><p>今週のレースはまだありません。</p>
      <p class="muted">枠順が出て指名できるようになったレースがここに出ます。締め切り（15時）のあと「結果発表」を押すと、二人の指名と理由が表示されます。一致・見送りに関係なく、その週の開催が終わるまで残ります。前の週のレースは「記録」で見られます。</p></section>`;
  }
  let lastDate = "";
  const cards = week.map((r) => {
    const head = r.race_date !== lastDate ? `<div class="daylbl">${dayLabel(r.race_date)}</div>` : "";
    lastDate = r.race_date;
    const d = decisionOf(r.id), b = betOf(r.id);
    let card;
    if (!d?.revealed || t(r.deadline) > now()) card = renderWaitCard(r);
    else if (resultOf(r.id) || (d.decision === "match" && b?.status !== "not_purchased")) card = resultCard(r);
    else card = renderRevealCard(r);   // 見送り・買わなかった（結果が出るまでは理由も見せる）
    return head + card;
  });
  return top + todoHtml + weekHead + cards.join("");
}

// 二人の提出状況（中身は出さない）
function submitRows(r) {
  return `<div class="subrows">${ROLES.map((role) => {
    const p = player(role);
    if (!p) return "";
    const s = statusOf(r.id).find((x) => x.role === role), done = s?.submitted;
    const hot = done && (p.user_id === D().uid ? picksOf(r.id).find((x) => x.user_id === p.user_id)?.confident : s.confident);
    return `<div><span>${esc(p.display_name)}${hot ? CONF_TAG : ""}</span>${done ? `<span class="ok">🔒 提出済み</span>` : `<span class="muted">まだ</span>`}</div>`;
  }).join("")}</div>`;
}
const raceHead = (r) => `<h2>${raceTitle(r)} ${stTag(r)}</h2>
    <div class="muted">${md(r.post_time)} ${esc(r.venue)}${r.race_no}R ・ 発走 ${hm(r.post_time)}</div>`;
// 締め切り前：提出状況と公開までの残り時間
function renderWaitCard(r) {
  const mine = picksOf(r.id).find((p) => p.user_id === D().uid);
  const myBox = !mine ? `<button style="width:100%" data-act="gopick" data-id="${r.id}">指名する</button>`
    : `<div class="mypick"><span>あなたの指名：${mine.horse_number == null ? "今回は見送る" : `${horseChip(r.id, mine.horse_number)}${mine.confident ? CONF_TAG : ""}`}</span>
       <button class="small" data-act="gopick" data-id="${r.id}">変更する</button></div>`;
  return `<section class="card" id="card-${r.id}">
    ${stepsBar(r)}
    ${raceHead(r)}
    ${submitRows(r)}
    <p>🕒 ${hm(r.deadline)} に発表 ・ <span class="cd" data-to="${r.deadline}"></span></p>
    ${myBox}
  </section>`;
}
// 締め切り後、まだ「結果発表」を押していない
function renderAnnounceCard(r) {
  return `<section class="card" id="card-${r.id}">
    ${stepsBar(r)}
    ${raceHead(r)}
    ${submitRows(r)}
    <p>締め切りました。二人の指名は…</p>
    <button class="primary announce" data-act="announce" data-id="${r.id}">📣 結果発表</button>
  </section>`;
}

// ---------- 発表のいちばん上の案内 ----------
const waitingFix = (id) => (D().corrections || []).find((c) => c.race_id === id);
// 購入が未記録のレース
function unrecordedNotice(list) {
  return list.filter((r) => decisionOf(r.id)?.decision === "match" && !betOf(r.id) && !waitingFix(r.id) && t(r.post_time) < now()).sort(byPost)
    .map((r) => `<div class="alert"><b>購入が未記録のレースがあります</b><br>${md(r.post_time)} ${esc(shortName(r.name))}<small>記録するまで、後のレースを購入できません</small><button class="small" data-act="gocard" data-id="${r.id}">このレースを見る</button></div>`).join("");
}
// 購入の事後入力の確認（入力した人には「確認待ち」）
function correctionNotice() {
  return (D().corrections || []).map((c) => {
    const r = D().races.find((x) => x.id === c.race_id);
    const n = betOf(c.race_id)?.horse_number ?? decisionOf(c.race_id)?.horse_number;
    const line = `${r ? `${md(r.post_time)} ${esc(shortName(r.name))}` : ""} ${n}番${c.amount ? `の複勝 <b>${yen(c.amount)}</b>` : "：<b>買わなかった</b>"}`;
    return c.requested_by === D().uid
      ? `<div class="alert"><b>相手の確認待ちです</b><br>${line}<small>確認されるまで、${c.amount ? "資金には入りません" : "記録は確定しません"}</small><p class="error" id="fixerr"></p><button class="small" data-act="fixno" data-id="${c.race_id}">取り下げる</button></div>`
      : `<div class="alert"><b>${c.amount ? "購入の事後入力" : "「買わなかった」"}を確認してください</b><br>${esc(nameOf(c.requested_by))}の入力：${line}<p class="error" id="fixerr"></p><button class="small" data-act="fixok" data-id="${c.race_id}">確認した</button> <button class="small" data-act="fixno" data-id="${c.race_id}">違います</button></div>`;
  }).join("");
}
// 同じ日に2レース以上一致したとき：後のレースを購入できない可能性
function sameDay(r) {
  return D().races.filter((x) => x.race_date === r.race_date && decisionOf(x.id)?.decision === "match").sort(byPost);
}
const gapMin = (a, b) => Math.round((t(b.post_time) - t(a.post_time)) / 60e3);
const gapText = (races) => (races.slice(1).some((r, i) => gapMin(races[i], r) < 30) ? "発走の間隔が短いため" : "結果が間に合わないことがあるため");
function sameDayNotice(list) {
  return [...new Set(list.map((r) => r.race_date))].map((d) => {
    const races = sameDay({ race_date: d });
    if (races.length < 2 || races.slice(1).every((r) => betOf(r.id))) return "";
    return `<div class="alert"><b>${d === todayJst() ? "今日は" : `${dayLabel(d)} は`}${races.length}レースで一致しました</b>
      <table>${races.map((r, i) => `<tr><td>${i + 1}. ${esc(shortName(r.name))}</td><td>発走 ${hm(r.post_time)}${i ? `（${gapMin(races[i - 1], r) ? `${gapMin(races[i - 1], r)}分後` : "同時刻"}）` : ""}</td></tr>`).join("")}</table>
      後のレースは、先のレースの結果が出てから金額が決まります。${gapText(races)}、<b>購入できない可能性があります。</b>
      <small>先のレースを「買わなかった」にすると、後のレースを全額で買えます</small></div>`;
  }).join("");
}

// ---------- 購入の事後入力 ----------
function lateForm(r) {
  if (!D().corrections || D().corrections.length) return "";
  const b = betOf(r.id), d = decisionOf(r.id);
  if (!(D().results || []).some((x) => x.race_id === r.id) || (d?.decision !== "match" && !b)) return "";
  if (D().restarts.some((x) => t(x.started_at) >= t(r.post_time))) return "";   // 前の挑戦
  if (D().bets.some((x) => x.status === "purchased" && byPost(x, r) > 0)) return "";   // あとのレースの購入がある
  const max = Math.floor((b?.status === "purchased" ? b.stake_before ?? b.planned_amount : D().fund.rolling) / 100) * 100;
  if (max < 100) return "";
  return `<div class="box gray"><b>${b?.status === "purchased" ? "購入額を訂正する" : "購入したのに入力できなかったとき"}</b>
    <label class="field">実際に買った金額（100円単位）<input type="number" id="la-${S.tab}-${r.id}" value="${b?.status === "purchased" ? b.actual_amount : max}" step="100" min="100" max="${max}"></label>
    <p class="muted">入力できる上限 ${yen(max)}。相手が確認すると確定します。</p>
    <p class="error" id="lerr-${r.id}"></p>
    <button class="primary" style="width:100%" data-act="late" data-id="${r.id}">購入を事後入力する</button></div>`;
}

function pickLines(r) {
  return ROLES.map((role) => {
    const p = player(role);
    if (!p) return "";
    const pk = picksOf(r.id).find((x) => x.user_id === p.user_id);
    let head;
    if (!pk) head = "未提出";
    else if (pk.horse_number == null) head = "今回は見送る";
    else head = `${horseChip(r.id, pk.horse_number)}${pk.confident ? CONF_TAG : ""}`;
    return `<div class="pick"><b class="pick-h">${esc(p.display_name)}：${head}</b>${pk?.reason ? `<span class="muted">${esc(pk.reason)}</span>` : ""}</div>`;
  }).join("");
}

function renderRevealCard(r) {
  const d = decisionOf(r.id);
  const b = betOf(r.id);
  let box;
  if (b) box = betBlock(r, b);
  else if (d.decision === "match") box = `<div class="box ok" id="pv-${r.id}">購入金額を計算中…</div>`;
  else box = `<div class="box gray"><b>${d.decision === "excluded" ? "対象外" : "見送り・持ち越し"}</b><br>${esc(d.note)}</div>`;
  return `<section class="card" id="card-${r.id}">
    ${stepsBar(r)}
    <h2>${raceTitle(r)} ${stTag(r)}</h2>
    <div class="muted">${md(r.post_time)} ${esc(r.venue)}${r.race_no}R ・ 発走 ${hm(r.post_time)}</div>
    ${pickLines(r)}
    ${box}
  </section>`;
}

async function fillPreviews() {
  for (const el of [...app.querySelectorAll('[id^="pv-"]')]) {
    const r = D().races.find((x) => x.id === el.id.slice(3));
    if (!r) continue;
    try {
      const [p] = await q(sb.rpc("purchase_preview", { r: r.id }));
      if (!p.ok) {
        el.className = "box warn";
        el.innerHTML = `<b>一致：${decisionOf(r.id).horse_number}番</b><br>${esc(p.message)}`;
        const day = sameDay(r);
        if (day.findIndex((x) => x.id === r.id) > 0 && t(r.post_time) > now()) el.innerHTML += `<br><b>${gapText(day)}、購入できない可能性があります</b>`;
        // 結果が出たあと：事後入力か「買わなかった」
        if (D().corrections && (D().results || []).some((x) => x.race_id === r.id) && !waitingFix(r.id)) {
          el.innerHTML += `${lateForm(r)}<p class="error" id="berr-${r.id}"></p><button data-act="nobuy" data-id="${r.id}" style="width:100%">買わなかった（相手の確認が必要）</button>`;
        }
        continue;
      }
      const late = now() > t(r.post_time) ? `<p class="muted">※発走時刻を過ぎています。押した時刻が記録に残ります。</p>` : "";
      el.innerHTML = `
        <b>購入：${p.horse_number}番の複勝に${yen(p.planned)}</b>
        ${p.fraction ? `<br>端数 ${yen(p.fraction)} は貯金へ` : ""}
        <p class="muted">馬券を買ったら「買った」を押してください。</p>
        <label class="field">実際に買った金額（100円単位）
          <input type="number" id="amt-${r.id}" value="${p.planned}" step="100" min="100" max="${p.planned}">
        </label>
        ${late}
        <p class="error" id="berr-${r.id}"></p>
        <div class="row">
          <button class="primary" data-act="buy" data-id="${r.id}">買った</button>
          <button data-act="nobuy" data-id="${r.id}">買わなかった</button>
        </div>`;
    } catch (e) {
      el.className = "box ng";
      el.textContent = friendly(e);
    }
  }
}

function betBlock(r, b) {
  const by = `記録：${esc(nameOf(b.recorded_by))} ${mdhm(b.recorded_at)}`;
  const late = b.recorded_late ? ` <span class="badge warn">発走後に記録（${hm(b.recorded_at)}）</span>` : "";
  const undo = b.outcome === "pending" || b.outcome === "not_purchased"
    ? `<button class="small" data-act="undo" data-id="${r.id}">記録を取り消す</button>` : "";
  if (b.status === "not_purchased") {
    return `<div class="box gray"><b>購入しなかった（資金は持ち越し）</b><br><span class="muted">${by}</span>${late}<br>${undo}</div>`;
  }
  const extra = [
    b.fraction ? `端数 ${yen(b.fraction)} は貯金へ` : "",
    b.planned_amount > b.actual_amount ? `買わなかった ${yen(b.planned_amount - b.actual_amount)} は持ち越し` : "",
  ].filter(Boolean).join(" ・ ");
  const head = `<b>購入済み：${b.horse_number}番の複勝 ${yen(b.actual_amount)}</b>${extra ? `<br>${extra}` : ""}<br><span class="muted">${by}</span>${late}`;
  if (b.outcome === "pending") {
    return `<div class="box ok">${head}</div>
      <div class="box gray">結果待ち（レース後に自動で取得します）<br>${undo}
        <details style="margin-top:6px"><summary class="muted">自動取得がうまくいかないとき：手で入力する</summary>
          <label class="field">結果
            <select id="mo-${r.id}"><option value="hit">的中</option><option value="miss">ハズレ</option><option value="refund">取消・除外（返還）</option></select>
          </label>
          <label class="field">払戻金の合計（的中のとき）<input type="number" id="mp-${r.id}" min="0" step="10"></label>
          <p class="error" id="merr-${r.id}"></p>
          <button data-act="manual" data-id="${r.id}">結果を記録する</button>
        </details>
      </div>`;
  }
  const koroCount = D().streak.at[r.id];
  const res = {
    hit: `<div class="box ok"><b class="koro">${koroCount}コロ成功中！</b><br>的中 ・ 払戻 ${yen(b.payout)}</div>`,
    miss: `<div class="box ng"><b>ハズレ</b></div>`,
    refund: `<div class="box gray"><b>出走取消・競走除外のため返還 ${yen(b.payout)}</b></div>`,
  }[b.outcome] || "";
  return `<div class="box ok">${head}</div>${res}${top3Block(r.id)}`;
}

// ---------- 記録画面の追加機能 ----------
const resultOf = (id) => (D().results || []).find((x) => x.race_id === id && x.top3?.length);
const placeOf = (id, n) => resultOf(id)?.top3?.find((h) => h.number === n)?.place ?? null;
// 何着だったか（4着以下も。取消・除外は「取消」）
function finishOf(id, n) {
  const res = resultOf(id);
  if (!res || n == null) return null;
  if ((res.scratched || []).includes(n)) return { label: "取消", top: false };
  const p = placeOf(id, n) ?? res.places?.[String(n)] ?? null;
  return p ? { label: `${p}着`, top: p <= 3, place: p } : { label: "4着以下", top: false };
}
const pickOf = (raceId, userId) => D().picks.find((p) => p.race_id === raceId && p.user_id === userId);
const revealedRaces = () => D().races.filter((r) => decisionOf(r.id)?.revealed && decisionOf(r.id)?.decision !== "excluded" && announced(r.id))
  .sort((a, b) => t(a.post_time) - t(b.post_time));

// 資金の推移グラフ（点を押すとレース名と金額）
function fundChart() {
  const pts = D().timeline.points;
  if (pts.length < 2) return `<p class="muted">購入の記録がたまると、ここにグラフが出ます。</p>`;
  const goal = D().settings.goal_amount;
  const maxV = Math.max(...pts.map((p) => p.total), 1);
  // 下は0円、上は目標金額（ゴール）。半分のところに点線。目標を超えたときだけ上を広げる
  const top = Math.max(goal, maxV * 1.05);
  const W = 320, H = 160, L = 40, R = 8, T = 22, B = 140;
  const x = (i) => L + (i * (W - L - R)) / Math.max(pts.length - 1, 1);
  const y = (v) => B - (v / top) * (B - T);
  const line = pts.map((p, i) => `${x(i).toFixed(1)},${y(p.total).toFixed(1)}`).join(" ");
  const sel = S.chartSel != null && pts[S.chartSel] ? S.chartSel : pts.length - 1;
  const mid = goal / 2;
  const fmtK = (v) => (v >= 10000 ? `${+(v / 10000).toFixed(1)}万` : v.toLocaleString("ja-JP"));
  const dots = pts.map((p, i) => {
    const c = p.kind === "miss" ? "var(--ng)" : p.kind === "start" ? "var(--muted)" : "var(--accent)";
    return `<circle cx="${x(i).toFixed(1)}" cy="${y(p.total).toFixed(1)}" r="${i === sel ? 5 : 3.2}" fill="${c}"></circle>
      <rect x="${(x(i) - 9).toFixed(1)}" y="${T - 6}" width="18" height="${B - T + 12}" fill="transparent" data-act="chartpt" data-id="${i}" style="cursor:pointer"></rect>`;
  }).join("");
  const p = pts[sel];
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="資金の推移">
      <line x1="${L}" y1="${y(goal)}" x2="${W - R}" y2="${y(goal)}" stroke="#ef9f27" stroke-width="1.5"></line>
      <text x="${W - R}" y="${y(goal) - 5}" text-anchor="end" font-size="10" fill="#ef9f27">ゴール ${yen(goal)}</text>
      <text x="${L - 4}" y="${y(goal) + 3}" text-anchor="end" font-size="10" fill="#ef9f27">${fmtK(goal)}</text>
      <line x1="${L}" y1="${y(mid)}" x2="${W - R}" y2="${y(mid)}" stroke="var(--muted)" stroke-dasharray="3 3"></line>
      <text x="${L - 4}" y="${y(mid) + 3}" text-anchor="end" font-size="10" fill="var(--muted)">${fmtK(mid)}</text>
      <line x1="${L}" y1="${B}" x2="${W - R}" y2="${B}" stroke="var(--muted)"></line>
      <text x="${L - 4}" y="${B + 3}" text-anchor="end" font-size="10" fill="var(--muted)">0円</text>
      <polyline points="${line}" fill="none" stroke="var(--accent)" stroke-width="2"></polyline>
      ${dots}
    </svg>
    <div class="chart-sel"><span>${esc(p.label)}</span><span>${p.from != null ? `${yen(p.from)} → ` : ""}<b>${yen(p.total)}</b></span></div>
    <p class="muted">点を押すと、そのときのレースと金額が出ます。赤い点はハズレ、灰色の点は挑戦の開始。</p>`;
}

// 兄弟対決：一致しなかったレースで、自分の馬だけが3着以内なら勝ち（両方なら着順が上のほう）
function rivalry() {
  const a = player("ani"), b = player("otouto");
  if (!a || !b) return "";
  const st = { [a.user_id]: { picks: 0, top3: 0, judged: 0, win: 0 }, [b.user_id]: { picks: 0, top3: 0, judged: 0, win: 0 } };
  let draw = 0;
  for (const r of revealedRaces()) {
    const res = resultOf(r.id);
    const pa = pickOf(r.id, a.user_id)?.horse_number, pb = pickOf(r.id, b.user_id)?.horse_number;
    [[a, pa], [b, pb]].forEach(([pl, n]) => {
      if (n == null) return;
      st[pl.user_id].picks += 1;
      if (res) { st[pl.user_id].judged += 1; if (placeOf(r.id, n)) st[pl.user_id].top3 += 1; }
    });
    if (!res || pa == null || pb == null || pa === pb) continue;
    const xa = placeOf(r.id, pa) ?? 99, xb = placeOf(r.id, pb) ?? 99;
    if (xa < xb) st[a.user_id].win += 1; else if (xb < xa) st[b.user_id].win += 1; else draw += 1;
  }
  const pct = (o) => (o.judged ? Math.round((o.top3 / o.judged) * 100) : 0);
  const A = st[a.user_id], Bs = st[b.user_id];
  return `<section class="card">
      <h2>兄弟対決</h2>
      <div class="vs"><div><div class="muted">${esc(a.display_name)}</div><div class="vs-n">${A.win}</div></div><div class="muted">勝ち数</div><div><div class="muted">${esc(b.display_name)}</div><div class="vs-n">${Bs.win}</div></div></div>
      <table class="vs-table">
        <tr><td>指名したレース</td><td>${A.picks}</td><td>${Bs.picks}</td></tr>
        <tr><td>指名馬が3着以内</td><td>${A.top3}回（${pct(A)}%）</td><td>${Bs.top3}回（${pct(Bs)}%）</td></tr>
      </table>
      <p class="muted">勝ち：一致しなかったレースで、自分の馬だけが3着以内（両方入れば着順が上のほう）。引き分け ${draw}</p>
    </section>`;
}

// 自己ベスト
function personalBests() {
  const tl = D().timeline;
  if (tl.points.length < 2) return "";
  const o = tl.bestOdds;
  const oRace = o ? D().races.find((x) => x.id === o.race_id) : null;
  const short = (iso) => (iso ? md(iso).slice(5, 10) : "");
  return `<section class="card">
      <h2>自己ベスト</h2>
      <div class="bests">
        <div><span class="muted">最高資金</span><b>${yen(tl.best.total)}</b><small>${tl.best.at ? md(tl.best.at).slice(0, 10) : "開始時"}</small></div>
        <div><span class="muted">最長コロ</span><b>${tl.bestKoro.n}コロ</b><small>${tl.bestKoro.n ? `${short(tl.bestKoro.from)}〜${short(tl.bestKoro.to)}` : "-"}</small></div>
        <div><span class="muted">最高の複勝</span><b>${o ? `${o.odds.toFixed(1)}倍` : "-"}</b><small>${oRace ? `${esc(shortName(oRace.name))}<br>${esc(horseName(oRace.id, o.number))}` : ""}</small></div>
      </div>
    </section>`;
}

// もしも一人で転がしていたら（自分の指名だけで複勝を買い続けた場合。端数は除く）
function soloWorld() {
  const init = D().settings.initial_amount;
  const races = revealedRaces();
  const sim = (pl) => {
    let roll = init, best = init, koro = 0, round = 1, endedAt = null, bets = 0;
    for (const r of races) {
      const res = (D().results || []).find((x) => x.race_id === r.id && x.place_payouts);
      const n = pickOf(r.id, pl.user_id)?.horse_number;
      if (!res || !resultOf(r.id) || n == null) continue;
      if (roll < 100) { round += 1; roll = init; koro = 0; endedAt = null; }
      const stake = Math.floor(roll / 100) * 100;
      const pp = res.place_payouts?.[String(n)];
      bets += 1;
      if ((res.scratched || []).includes(n)) roll = stake;               // 出走取消は返還
      else if (pp) { roll = Math.floor((stake * pp) / 100); koro += 1; } // 的中
      else { roll = 0; koro = 0; endedAt = r.post_time; }                // ハズレ
      best = Math.max(best, roll);
    }
    const status = !bets ? "まだ指名の記録がありません"
      : roll < 100 ? `${md(endedAt).slice(5, 10)} ハズレで終了<br>次のレースから${yen(init)}でやり直し`
      : koro ? `いま ${koro}コロ中` : "転がし中";
    return `<div class="solo"><div class="solo-n">${esc(pl.display_name)}${round > 1 ? ` <span class="muted">挑戦${round}回目</span>` : ""}</div>
      <div class="solo-v">${yen(roll)}</div><div class="muted">${status}<br>最高 ${yen(best)}</div></div>`;
  };
  const ps = ROLES.map(player).filter(Boolean);
  return `<section class="card">
      <h2>もしも一人で転がしていたら</h2>
      <p class="muted">初期資金 ${yen(init)} から、自分の指名だけで複勝を買い続けていたら（端数は除く）</p>
      <div class="solo-grid">${ps.map(sim).join("")}</div>
    </section>`;
}

// これまでの挑戦・リタイア
function challengesCard(f, pendingRace) {
  const chs = D().timeline.challenges;
  const cur = chs[chs.length - 1];
  if (f.purchases === 0 && chs.length === 1) return "";
  const canRetire = f.purchases > 0 && f.rolling >= 100 && !pendingRace;
  const retire = !canRetire ? "" : S.retire
    ? `<div class="box gray">
        <label class="field" style="margin-top:0">次の初期資金（100円単位）<input type="number" id="chamt" value="${D().settings.initial_amount}" step="100" min="100"></label>
        <p class="muted">いまの転がし中の資金（${yen(f.rolling)}）はここで確定し、記録に残ります。</p>
        <p class="error" id="cherr"></p>
        <div class="row"><button class="primary" data-act="startch">リタイアして第${cur.no + 1}回挑戦を始める</button><button data-act="cancelretire">やめる</button></div>
      </div>`
    : `<button class="small" data-act="retire">リタイアしてやり直す</button>`;
  const rows = [...chs].reverse().map((c) => {
    const range = `${c.start ? md(c.start).slice(0, 10) : "最初"}〜${c.end ? md(c.end).slice(5, 10) : ""}`;
    const how = c.end ? (c.reason === "bust" ? "ハズレで終了" : `リタイア（${yen(c.endAmount)}）`) : "";
    return `<div class="ch-row"><span>第${c.no}回 ${c.end ? `<span class="muted">${range}</span>` : `<span class="badge info">挑戦中</span>`}</span>
      <span class="muted">最高 ${yen(c.max)} ・ ${c.maxKoro}コロ${how ? ` ・ ${how}` : ""}</span></div>`;
  }).join("");
  return `<section class="card">
      <h2>これまでの挑戦</h2>
      ${rows}
      <div style="margin-top:10px">${retire}</div>
    </section>`;
}

// ---------- 一致したレースのカード（発表画面の「今やること」「結果待ち」「結果」） ----------
//  一致したレース（買わなかったものは除く）。直近14日と、まだやること（購入・確認・結果待ち）があるもの
function resultRaces() {
  return D().races.filter((r) => decisionOf(r.id)?.decision === "match" && announced(r.id)
    && betOf(r.id)?.status !== "not_purchased"
    && (t(r.post_time) > now() - 14 * 86400e3 || needsAction(r) || waitingFix(r.id)));
}
function resultCard(r) {
  const d = decisionOf(r.id), b = betOf(r.id), res = resultOf(r.id);
  const bought = b?.status === "purchased";
  let badge, sub;
  if (d.decision !== "match") badge = `<span class="badge">見送り</span>`;
  else if (b?.status === "not_purchased") badge = `<span class="badge">買わなかった</span>`;
  else if (bought && b.outcome === "hit") badge = `<span class="badge gold">🎯 的中 ${D().streak.at[r.id] || ""}コロ</span>`;
  else if (bought && b.outcome === "miss") badge = `<span class="badge ng">ハズレ</span>`;
  else if (bought && b.outcome === "refund") badge = `<span class="badge">返還</span>`;
  else if (bought) badge = `<span class="badge info">結果待ち</span>`;
  else if (waitingFix(r.id)) badge = `<span class="badge warn">相手の確認待ち</span>`;
  else badge = `<span class="badge warn">購入待ち</span>`;
  const skipNote = String(d.note ?? "").replace(/^指名が違うため見送り（[^）]*）/, "意見が割れた").replace(/（資金は持ち越し）$/, "");
  sub = d.decision !== "match" ? `${esc(skipNote || "見送り")}（資金は持ち越し）`
    : bought && b.outcome !== "pending"
      ? `${horseChip(r.id, b.horse_number)} の複勝 ${yen(b.actual_amount)} → <b>${yen(b.payout)}</b>`
      : `${horseChip(r.id, d.horse_number)} で一致${b?.status === "not_purchased" ? "（資金は持ち越し）" : ""}`;
  // 購入の操作：買う前は金額と「買った／買わなかった」、買ったあとは結果待ち（取り消し・手入力）
  const fix = waitingFix(r.id);
  const buyBox = fix || d.decision !== "match" ? "" : !b ? `<div class="box ok" id="pv-${r.id}">購入金額を計算中…</div>`
    : bought && b.outcome === "pending" ? betBlock(r, b) : "";
  const lines = ROLES.map((role) => {
    const p = player(role);
    if (!p) return "";
    const pk = pickOf(r.id, p.user_id), n = pk?.horse_number;
    const fin = res ? finishOf(r.id, n) : null, pl = fin?.top ? fin.place : null;
    let mark = "";
    if (res) mark = n == null ? "－" : `${fin.label}${fin.top ? " ◎" : ""}`;
    if (res && d.decision !== "match" && n != null && pl) {
      const other = ROLES.map(player).find((x) => x && x.user_id !== p.user_id);
      const on = other && pickOf(r.id, other.user_id)?.horse_number;
      const op = on != null ? placeOf(r.id, on) : null;
      if (!op || pl < op) mark += " 勝ち！";
    }
    const head = !pk ? "未提出" : n == null ? "見送る" : `${horseChip(r.id, n)}${pk.confident ? CONF_TAG : ""}`;
    return `<div class="pk ${pl ? "in" : ""}"><span class="pick-h">${esc(p.display_name)}：${head}</span><span class="pk-m">${mark}</span>${pk?.reason ? `<span class="pk-r">理由：${esc(pk.reason)}</span>` : ""}</div>`;
  }).join("");
  const replay = bought && ["hit", "miss", "refund"].includes(b.outcome)
    ? `<button class="replay" data-act="replay" data-id="${r.id}">▶ 結果の演出をもう一度見る</button>` : "";
  return `<section class="card" id="card-${r.id}">
    ${stepsBar(r)}
    <h2>${raceTitle(r)} ${badge}</h2>
    <div class="muted">${esc(r.venue)}${r.race_no}R ・ 発走 ${hm(r.post_time)}</div>
    <div class="res-sub">${sub}</div>
    ${top3Block(r.id)}
    <div class="pks">${lines}</div>
    ${buyBox}
    ${replay}
  </section>`;
}

// ---------- 4. 記録画面 ----------
// 転がしの記録（購入したレースだけ。挑戦ごと、新しい順）
function ledgerCard() {
  const { ledger, challenges, streak } = D().timeline;
  const row = ({ bet: b, koro }) => {
    const r = D().races.find((x) => x.id === b.race_id);
    const fin = finishOf(b.race_id, b.horse_number);
    const [cls, to, note] = {
      hit: ["ok", yen(b.payout), `（${(b.payout / b.actual_amount).toFixed(1)}倍）`],
      miss: ["ng", yen(b.payout), "（ハズレ）"],
      refund: ["gray", yen(b.payout), "（返還）"],
    }[b.outcome] || ["warn", "結果待ち", ""];
    return `<div class="lg">
      <div><span class="lg-k ${cls}">${koro ? `${koro}コロ目` : "返還"}</span> <span class="muted">${md(b.post_time)}</span>${b.entered_after ? ` <span class="badge warn">事後入力</span>` : ""}</div>
      <div>${r ? raceTitle(r) : ""}</div>
      <div>${horseChip(b.race_id, b.horse_number)}${fin ? `<span class="fin ${fin.top ? "in" : "out"}">${fin.label}</span>` : ""}</div>
      <div class="lg-y ${cls}"><span>${yen(b.actual_amount)} →</span><b>${to}</b>${note ? `<span>${note}</span>` : ""}</div>
    </div>`;
  };
  const groups = [...challenges].reverse().map((c) => {
    const list = ledger.filter((x) => x.ch === c.no).reverse();
    if (!list.length) return "";
    return `<div class="lg-ch"><span>第${c.no}回挑戦</span><span>${c.no === challenges.length ? `いま ${streak}コロ` : `最長 ${c.maxKoro}コロ`}</span></div>${list.map(row).join("")}`;
  }).join("");
  return `<section class="card"><h2>転がしの記録</h2>${groups || `<p class="muted">購入したレースはまだありません。</p>`}</section>`;
}

function renderRecord() {
  const f = D().fund;
  const goal = D().settings.goal_amount;
  const total = f.rolling + f.savings;
  const pct = Math.min(100, Math.floor((total / goal) * 100));
  const remain = goal - total;
  const streak = D().streak.current;
  const initial = D().settings.initial_amount;
  const canEditInit = !D().bets.some((b) => b.status === "purchased");   // 最初の購入の前だけ変更できる
  const initBlock = !canEditInit
    ? `<div class="muted" style="margin-top:8px">初期資金 ${yen(initial)}</div>`
    : S.editInit
    ? `<div class="box gray">
        <label class="field" style="margin-top:0">初期資金（100円単位）<input type="number" id="initamt" value="${initial}" step="100" min="100"></label>
        <p class="muted">最初の購入を記録する前だけ変更できます。</p>
        <p class="error" id="ierr"></p>
        <div class="row"><button class="primary" data-act="saveinit">保存</button><button data-act="cancelinit">やめる</button></div>
      </div>`
    : `<div class="muted" style="margin-top:8px">初期資金 ${yen(initial)} <button class="small" data-act="editinit">変更</button></div>`;
  const goalBlock = S.editGoal
    ? `<div class="box gray">
        <label class="field" style="margin-top:0">目標金額（1,000円単位）<input type="number" id="goalamt" value="${goal}" step="1000" min="1000"></label>
        <p class="muted">いつでも変更できます。</p>
        <p class="error" id="gerr"></p>
        <div class="row"><button class="primary" data-act="savegoal">保存</button><button data-act="cancelgoal">やめる</button></div>
      </div>`
    : `<div class="muted" style="margin-top:4px">目標金額 ${yen(goal)} <button class="small" data-act="editgoal">変更</button></div>`;
  const notPurchased = D().bets.filter((b) => b.status === "not_purchased").length;
  const skips = D().decisions.filter((d) => d.decision === "skip").length + notPurchased;
  const pendingRace = f.pending_race ? D().races.find((r) => r.id === f.pending_race) : null;
  const chNo = D().timeline.challenges.length;
  const over = f.rolling < 100 && !pendingRace && f.purchases > 0
    ? `<div class="box ng">ハズレで転がし中の資金が0円になりました。（端数貯金 ${yen(f.savings)}）<br>初期資金を入れて、次の挑戦を始められます。
        <label class="field">次の初期資金（100円単位）<input type="number" id="chamt" value="${D().settings.initial_amount}" step="100" min="100"></label>
        <p class="error" id="cherr"></p>
        <button class="primary" data-act="startch" style="width:100%">第${chNo + 1}回挑戦を始める</button></div>` : "";

  const HIST_FROM = "2026-11-01";   // 「これまでのレース」は11月以降だけ
  const hist = D().races
    .filter((r) => r.race_date >= HIST_FROM)
    .filter((r) => (decisionOf(r.id)?.revealed && (announced(r.id) || decisionOf(r.id)?.decision === "excluded"))
      || (decisionOf(r.id)?.decision === "excluded" && t(r.deadline) < now()))
    .sort((a, b) => byPost(b, a));
  const shown = hist.filter((r) => S.gradeFilter === "all" || gradeNo(r.grade) === S.gradeFilter);

  return `<section class="card">
      <div class="muted">現在の資金${D().restarts.length ? ` <span class="badge info">第${chNo}回挑戦</span>` : ""}</div>
      <div class="big">${yen(total)}</div>
      <div class="muted">転がし中 ${yen(f.rolling)} ＋ 端数貯金 ${yen(f.savings)}${pendingRace ? `<br>（${esc(shortName(pendingRace.name))} の結果待ち）` : ""}</div>
      ${fx.snowRun(streak, fx.snowStage(total, D().timeline.challenges.at(-1).initial, goal))}
      <div class="goal-line">${remain > 0 ? `目標 ${yen(goal)} まで <b>あと ${yen(remain)}</b>` : `<b>目標 ${yen(goal)} 達成！</b>`}</div>
      <div class="bar"><div style="width:${pct}%"></div></div>
      ${initBlock}
      ${goalBlock}
      <div class="metrics">
        <div><span class="muted">購入</span><b>${f.purchases}回</b></div>
        <div><span class="muted">的中</span><b>${f.hits}回</b></div>
        <div><span class="muted">見送り</span><b>${skips}回</b></div>
      </div>
      ${over}
    </section>
    <section class="card">
      <h2>資金の推移</h2>
      ${fundChart()}
    </section>
    ${rivalry()}
    ${personalBests()}
    ${soloWorld()}
    ${challengesCard(f, pendingRace)}
    ${correctionNotice()}
    ${ledgerCard()}
    <section class="card">
      <h2>これまでのレース</h2>
      ${gradeChips(hist)}
      ${shown.length ? shown.map(histRow).join("") : `<p class="muted">${hist.length ? "このグレードのレースはまだありません。" : "まだ記録はありません。"}</p>`}
      <p class="muted">各行を押すと、二人の指名と理由が見られます。</p>
    </section>`;
}

// グレードの番号（J・GⅠ などの障害も同じ番号にまとめる）
const gradeNo = (grade) => String(grade ?? "").match(/G\s*([123])/)?.[1] ?? null;
// 記録「これまでのレース」の絞り込み（すべて・GⅠ・GⅡ・GⅢ）。選んだものはこの端末に覚えておく
function gradeChips(hist) {
  const keys = [["all", "すべて"], ["1", "GⅠ"], ["2", "GⅡ"], ["3", "GⅢ"]];
  return `<div class="gchips">${keys.map(([k, label]) => {
    const n = k === "all" ? hist.length : hist.filter((r) => gradeNo(r.grade) === k).length;
    return `<button class="gchip g-${k}${[k, "all"].includes(S.gradeFilter) ? " on" : ""}" aria-pressed="${[k, "all"].includes(S.gradeFilter)}" data-act="gradefilter" data-id="${k}">${label} <span class="n">${n}</span></button>`;
  }).join("")}</div>`;
}

function histRow(r) {
  const d = decisionOf(r.id);
  const b = betOf(r.id);
  let badge;
  if (b?.outcome === "hit") badge = `<span class="badge hit">転がし成功！ ${D().streak.at[r.id]}コロ</span>`;
  else if (b?.outcome === "miss") badge = `<span class="badge ng">ハズレ</span>`;
  else if (b?.outcome === "refund") badge = `<span class="badge">返還</span>`;
  else if (b?.outcome === "pending") badge = `<span class="badge info">結果待ち</span>`;
  else if (b?.outcome === "not_purchased") badge = `<span class="badge">購入せず</span>`;
  else if (d.decision === "excluded") badge = `<span class="badge">対象外</span>`;
  else if (d.decision === "match") badge = `<span class="badge warn">購入待ち</span>`;
  else badge = `<span class="badge">見送り</span>`;

  const nums = ROLES.map((role) => {
    const p = player(role);
    const pk = p && picksOf(r.id).find((x) => x.user_id === p.user_id);
    return `${esc(p?.display_name ?? "")}：${pk ? (pk.horse_number != null ? `${pk.horse_number}番` : "見送り") : "未提出"}`;
  }).join(" ／ ");
  let money = "";
  if (b?.status === "purchased") {
    money = ` ・ ${yen(b.actual_amount)}${b.payout != null ? ` → ${yen(b.payout)}` : ""}`;
  }
  const late = b?.entered_after ? ` <span class="badge warn">事後入力</span>` : b?.recorded_late ? ` <span class="badge warn">発走後に記録（${hm(b.recorded_at)}）</span>` : "";
  return `<details class="hist" data-id="${r.id}" ${S.openHist.has(r.id) ? "open" : ""}>
    <summary><span class="htitle"><span class="hname">${md(r.post_time)} ${esc(shortName(r.name))}</span>${gradeBadge(r.grade)}</span>${badge}</summary>
    <div class="muted">${d.decision === "excluded" ? esc(d.note) : `${nums}${money}`}${late}</div>
    ${d.decision === "excluded" ? "" : pickLines(r)}
    ${d.decision !== "excluded" && d.decision !== "match" ? `<p class="muted">${esc(d.note)}</p>` : ""}
    ${top3Block(r.id)}
    ${S.openHist.has(r.id) || b || d.decision === "match" ? lateForm(r) : ""}
  </details>`;
}

// ---------- 締め切りの残り時間 ----------
let reloading = false;
function tick() {
  document.querySelectorAll(".cd").forEach((el) => {
    const ms = t(el.dataset.to) - now();
    if (ms <= 0) {
      el.textContent = "（締め切りました）";
      if (!reloading) { reloading = true; setTimeout(() => refresh().finally(() => { reloading = false; }), 1500); }
      return;
    }
    el.textContent = `あと ${fmtLeft(ms)}`;
    el.classList.toggle("hot", ms <= 5 * 60e3);   // 締め切り5分前から赤く脈打つ
  });
  if (!S.data) return;
  const raceById = (id) => D().races.find((x) => x.id === id);
  document.querySelectorAll("[data-st]").forEach((el) => {
    const r = raceById(el.dataset.st);
    if (!r) return;
    const st = raceStatus(r);
    el.className = `st ${st.cls}`;
    el.textContent = st.label;
  });
  document.querySelectorAll("[data-sdot]").forEach((el) => {
    const r = raceById(el.dataset.sdot);
    if (!r) return;
    const st = raceStatus(r);
    el.className = `sdot ${st.cls}`;
    el.title = st.label;
  });
}
setInterval(tick, 1000);

async function refresh() {
  try {
    await loadAll();
    render();
  } catch (e) {
    console.error(e);
  }
}
// 1分ごとに最新の状態へ（入力中は更新しない）
setInterval(() => {
  const a = document.activeElement;
  if (S.data && !S.busy && !(a && ["TEXTAREA", "INPUT", "SELECT"].includes(a.tagName))) refresh();
}, 60e3);
document.addEventListener("visibilitychange", () => { if (!document.hidden && S.data) refresh(); });

// ---------- ボタン操作 ----------
const val = (id) => document.getElementById(id)?.value ?? "";
const showErr = (id, msg) => { const el = document.getElementById(id); if (el) el.textContent = msg; };

async function act(fn, errId) {
  if (S.busy) return;
  S.busy = true;
  try {
    await fn();
    await loadAll();
    render();
  } catch (e) {
    showErr(errId, friendly(e));
  } finally {
    S.busy = false;
  }
}

tabs.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tab]");
  if (!b) return;
  if (b.dataset.tab === "pick" && S.tab !== "pick") S.pickDate = null;   // 指名画面に入るたびに今日の日付から
  S.tab = b.dataset.tab;
  S.fxShown.clear();   // 画面を開くたびに演出を流す
  render();
  window.scrollTo(0, 0);
});

app.addEventListener("toggle", (e) => {
  const d = e.target;
  if (d.tagName !== "DETAILS" || !d.dataset.id) return;
  if (d.open) S.openHist.add(d.dataset.id); else S.openHist.delete(d.dataset.id);
}, true);

app.addEventListener("input", (e) => {
  if (e.target.id === "reason") S.draft[e.target.dataset.id] = e.target.value;
});

app.addEventListener("change", (e) => {
  if (e.target.id === "starttab") return saveSetting("start_tab", e.target.value);
  if (e.target.dataset.act === "sel") {
    S.sel[e.target.dataset.id] = Number(e.target.value);
    const keep = document.getElementById("reason")?.value;
    if (keep !== undefined) S.draft[e.target.dataset.id] = keep;
    render();
  }
});

document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || b.dataset.act === "sel") return;
  const id = b.dataset.id;
  switch (b.dataset.act) {
    case "help":
      help.hidden = false;
      help.scrollTop = 0;
      return;
    case "helpclose":
      help.hidden = true;
      return;
    case "rename":
      if (S.data) showSettings();
      return;
    case "editname":
      return showNameSetup(true);
    case "setsw":
      return saveSetting(id, !D().my[id]);
    case "closeset":
      S.naming = false;
      tabs.hidden = false;
      return render();
    case "announce": {
      const r = D().races.find((x) => x.id === id);
      if (!r) return;
      fx.markSeen(`ann:${id}`);
      return playAnnounce(r, () => {
        render();
        document.getElementById(`card-${id}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
      });
    }
    case "replay": {
      const bb = betOf(id);
      if (bb) playResult(bb, () => {});
      return;
    }
    case "gopick": {
      const r = D().races.find((x) => x.id === id);
      if (!r) return;
      S.tab = "pick"; S.pickDate = r.race_date; S.pickVenue = r.venue; S.pickRace = r.id;
      if (myPick(id)) S.editing.add(id);   // 発表の「変更する」からは、すぐ選び直せる状態で開く
      render();
      return window.scrollTo({ top: 0 });
    }
    case "gocard":
      document.getElementById(`card-${id}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    case "late": {
      const amt = Number(val(`la-${S.tab}-${id}`));
      if (!amt || amt < 100 || amt % 100 !== 0) return showErr(`lerr-${id}`, "金額は100円単位で入力してください");
      if (!confirm(`${yen(amt)} 購入していたことを事後入力します。相手が確認すると確定します。よろしいですか？`)) return;
      return act(() => q(sb.rpc("request_late_bet", { r: id, p_amount: amt })), `lerr-${id}`);
    }
    case "fixok":
      if (!confirm("この事後入力を確認して、記録を確定します。よろしいですか？")) return;
      return act(() => q(sb.rpc("resolve_late_bet", { r: id, p_ok: true })), "fixerr");
    case "fixno":
      if (!confirm("この事後入力を取り消します。よろしいですか？")) return;
      return act(() => q(sb.rpc("resolve_late_bet", { r: id, p_ok: false })), "fixerr");
    case "cancelname":
      return showSettings();
    case "savename": {
      const name = val("dname").trim();
      if (!name) return showErr("nerr", "表示名を入力してください");
      if (S.busy) return;
      S.busy = true;
      try {
        await q(sb.rpc("set_display_name", { p_name: name }));
        S.naming = false;
        await start();
      } catch (e) {
        showErr("nerr", friendly(e));
      } finally {
        S.busy = false;
      }
      return;
    }
    case "refreshodds": {
      if (S.busy) return;
      S.busy = true;
      b.disabled = true;
      b.textContent = "取得中…";
      try {
        const { data, error } = await sb.functions.invoke("refresh-odds", { body: { race_id: id } });
        if (error) {
          let msg = "";
          try { msg = (await error.context?.json())?.error ?? ""; } catch { /* 読めないときは下の文言 */ }
          S.oddsMsg[id] = msg || "オッズを更新できませんでした。少し待ってからもう一度押してください";
        } else {
          S.oddsMsg[id] = data?.message || data?.error || "";
        }
        await loadAll();
      } catch (e) {
        S.oddsMsg[id] = friendly(e);
      } finally {
        S.busy = false;
        render();
      }
      return;
    }
    case "login": {
      const { error } = await sb.auth.signInWithPassword({ email: val("email").trim(), password: val("pw") });
      if (error) return showLogin("メールアドレスかパスワードが違います");
      return start();
    }
    case "logout":
      await sb.auth.signOut();
      S.data = null; S.tab = null; S.naming = false;
      return showLogin();
    case "reload":
      return start();
    case "editinit":
      S.editInit = true;
      return render();
    case "cancelinit":
      S.editInit = false;
      return render();
    case "saveinit": {
      const amt = Number(val("initamt"));
      if (!amt || amt < 100 || amt % 100 !== 0) return showErr("ierr", "100円以上、100円単位で入力してください");
      if (!confirm(`初期資金を ${yen(amt)} に変更します。よろしいですか？`)) return;
      return act(async () => {
        await q(sb.rpc("set_initial_amount", { p_amount: amt }));
        S.editInit = false;
      }, "ierr");
    }
    case "chartpt":
      S.chartSel = Number(id);
      return render();
    case "retire":
      S.retire = true;
      return render();
    case "cancelretire":
      S.retire = false;
      return render();
    case "startch": {
      const amt = Number(val("chamt"));
      if (!amt || amt < 100 || amt % 100 !== 0) return showErr("cherr", "100円以上、100円単位で入力してください");
      const n = D().timeline.challenges.length + 1;
      if (!confirm(`初期資金 ${yen(amt)} で第${n}回挑戦を始めます。よろしいですか？`)) return;
      return act(async () => {
        await q(sb.rpc("start_challenge", { p_amount: amt }));
        S.retire = false;
        S.chartSel = null;
      }, "cherr");
    }
    case "refreshall":
      if (S.refreshing) return;
      S.refreshing = true;
      render();
      {
        let msg = "";
        try {       // その場でJRAから取得（別の取得が動いていたら、終わるまで待つ）
          for (let i = 0; i < 8; i++) {
            const { data, error } = await sb.functions.invoke("sync", { body: {} });
            if (error) throw error;
            if (data?.errors?.length) msg = `一部を取得できませんでした。\n${data.errors.join("\n")}`;
            if (!data?.running) break;
            await new Promise((r) => setTimeout(r, 5000));
          }
        } catch (e) {
          console.error(e);
          msg = "JRAから取得できませんでした。少し待ってからもう一度押してください";
        }
        try { await loadAll(); } catch (e) { console.error(e); }
        S.refreshing = false;
        render();
        if (msg) alert(msg);
      }
      return;
    case "gradefilter":
      S.gradeFilter = id;
      try { localStorage.setItem("gradeFilter", S.gradeFilter); } catch { /* 覚えられなくても絞り込みはできる */ }
      render();
      break;
    case "editgoal":
      S.editGoal = true;
      return render();
    case "cancelgoal":
      S.editGoal = false;
      return render();
    case "savegoal": {
      const amt = Number(val("goalamt"));
      if (!amt || amt < 1000 || amt % 1000 !== 0) return showErr("gerr", "1,000円以上、1,000円単位で入力してください");
      if (!confirm(`目標金額を ${yen(amt)} に変更します。よろしいですか？`)) return;
      return act(async () => {
        await q(sb.rpc("set_goal_amount", { p_amount: amt }));
        S.editGoal = false;
      }, "gerr");
    }
    case "pickdate":
      S.pickDate = id;
      return render();
    case "pickvenue":
      S.pickVenue = id;
      return render();
    case "pickrace":
      S.pickRace = id;
      return render();
    case "conf": {
      const on = !confOf(id);
      S.conf[id] = on;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on);
      b.querySelector(".conf-st").textContent = on ? "ON" : "OFF";
      b.classList.remove("go");
      if (on) { void b.offsetWidth; b.classList.add("go"); }   // ONにするたびに動かす
      const n = S.sel[id] !== undefined ? S.sel[id] : picksOf(id).find((p) => p.user_id === D().uid)?.horse_number;
      const sub = app.querySelector('[data-act="submit"]');
      if (sub) sub.textContent = submitLabel(n, on, !!myPick(id));
      return;
    }
    case "editpick":
      S.editing.add(id); S.peek.delete(id);
      return render();
    case "editcancel":
      endEdit(id);
      return render();
    case "peek":
      if (S.peek.has(id)) S.peek.delete(id); else S.peek.add(id);
      return render();
    case "submit": {
      const n = S.sel[id] !== undefined ? S.sel[id] : picksOf(id).find((p) => p.user_id === D().uid)?.horse_number;
      const reason = val("reason").trim();
      if (n == null) return showErr("perr", "馬を選んでください");
      if (!reason) return showErr("perr", "理由を入力してください");
      return act(async () => {
        await savePick({ race_id: id, user_id: D().uid, horse_number: n, reason, confident: confOf(id) });
        endEdit(id);
      }, "perr");
    }
    case "skip": {
      if (!confirm("このレースは「今回は見送る」で提出します。よろしいですか？")) return;
      const reason = val("reason").trim();
      return act(async () => {
        await savePick({ race_id: id, user_id: D().uid, horse_number: null, reason, confident: false });
        endEdit(id);
      }, "perr");
    }
    case "buy": {
      const amt = Number(val(`amt-${id}`));
      if (!amt || amt % 100 !== 0) return showErr(`berr-${id}`, "金額は100円単位で入力してください");
      if (!confirm(`${yen(amt)} 購入したことを記録します。よろしいですか？`)) return;
      return act(() => q(sb.rpc("confirm_purchase", { r: id, p_actual: amt })), `berr-${id}`);
    }
    case "nobuy":
      if (!confirm(`馬券を買わなかったことを${D().corrections && (D().results || []).some((x) => x.race_id === id) ? "入力します。相手が確認すると確定します" : "記録します（資金は持ち越し）"}。よろしいですか？`)) return;
      return act(() => q(sb.rpc("mark_not_purchased", { r: id })), `berr-${id}`);
    case "undo":
      if (!confirm("この記録を取り消します。よろしいですか？")) return;
      return act(() => q(sb.rpc("undo_bet", { r: id })), `merr-${id}`);
    case "manual": {
      const outcome = val(`mo-${id}`);
      const payout = Number(val(`mp-${id}`) || 0);
      if (outcome === "hit" && !payout) return showErr(`merr-${id}`, "払戻金の合計を入力してください");
      if (!confirm("この内容で結果を記録します。よろしいですか？")) return;
      return act(() => q(sb.from("results").upsert({
        race_id: id, source: "manual", manual_outcome: outcome, manual_payout: outcome === "hit" ? payout : null,
      }, { onConflict: "race_id" })), `merr-${id}`);
    }
  }
});

sb.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_OUT") showLogin();
});

start();
