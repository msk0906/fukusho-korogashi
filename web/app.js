// 複勝ころがし 画面の動き
// index.html?demo で開くと検証用（デモ）。本番のデータベースにはつながらず、demo.js の見本データを使う
const DEMO = new URLSearchParams(location.search).has("demo");
const { createClient } = DEMO
  ? await import("./demo.js")
  : await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");

const app = document.getElementById("app");
const tabs = document.getElementById("tabs");
const who = document.getElementById("who");
const logoutBox = document.getElementById("logout");
const help = document.getElementById("help");
const cfg = window.APP_CONFIG || {};

if (DEMO) {
  document.title = "【検証用】複勝ころがし";
  document.body.insertAdjacentHTML("afterbegin", `<div class="demo-bar">検証用の画面です（見本データ・本番には保存されません。再読み込みで元に戻ります）</div>`);
} else if (!cfg.SUPABASE_URL || !cfg.SUPABASE_KEY) {
  app.innerHTML = `<section class="card"><p class="error">接続先（config.js）が設定されていません。マニュアルの手順を確認してください。</p></section>`;
  throw new Error("config missing");
}
const sb = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY);

// ---------- 状態 ----------
const S = {
  data: null,
  tab: null,
  pickRace: null,
  draft: {},     // 入力途中の理由（自動更新で消えないように保存）
  sel: {},       // 選択途中の馬番
  oddsMsg: {},   // 「オッズ更新」ボタンの結果メッセージ
  naming: false, // 表示名の入力画面を出しているか
  editInit: false, // 初期資金を編集中か
  openHist: new Set(), // 記録画面で開いている行（自動更新で閉じないように）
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
const md = (iso) => { const d = new Date(iso).toLocaleDateString("sv-SE", tz); return `${ymdOf(d)}(${wdOf(d)})`; };
const mdhm = (iso) => `${md(iso)} ${hm(iso)}`;
const now = () => Date.now();
const t = (iso) => new Date(iso).getTime();
const byPost = (a, b) => t(a.post_time) - t(b.post_time);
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
const horseName = (id, n) => horsesOf(id).find((h) => h.number === n)?.horse_name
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
  const [players, races, picks, status, decisions, bets, fundRows, settings, results] = await Promise.all([
    q(sb.from("players").select("*")),
    q(sb.from("races").select("*").order("post_time", { ascending: false }).limit(500)),
    q(sb.from("picks").select("*")),
    q(sb.rpc("submission_status")),
    q(sb.rpc("all_decisions")),
    q(sb.from("bet_settlements").select("*")),
    q(sb.rpc("fund_state")),
    q(sb.from("app_settings").select("*").single()),
    q(sb.from("results").select("race_id,top3,place_payouts")),
  ]);
  const recentIds = races.filter((r) => t(r.post_time) > now() - 4 * 86400e3).map((r) => r.id);
  const horses = recentIds.length ? await q(sb.from("horses").select("*").in("race_id", recentIds)) : [];
  S.data = { uid: user.id, players, races, picks, status, decisions, bets, fund: fundRows[0], settings, horses, results,
             streak: calcStreak(bets) };
}

// 何コロ（何連続の的中）か。返還は数えずに続け、ハズレで0に戻る
function calcStreak(bets) {
  const at = {};
  let n = 0;
  bets.filter((b) => b.status === "purchased" && b.outcome !== "pending")
    .sort((a, b) => t(a.post_time) - t(b.post_time))
    .forEach((b) => {
      if (b.outcome === "hit") n += 1;
      else if (b.outcome === "miss") n = 0;
      at[b.race_id] = n;
    });
  return { current: n, at };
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
      <span class="od">単 ${h.win_odds ?? "-"}<small>複 ${h.place_payout != null ? (h.place_payout / 100).toFixed(1) : "-"}</small></span>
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
  who.innerHTML = `<button class="name" data-act="rename" title="表示名を変更">${esc(me.display_name)}</button>`;
  logoutBox.innerHTML = `<button class="small" data-act="logout">ログアウト</button>`;
  if (me.name_set === false) return showNameSetup(false);   // 初回ログイン：表示名を決める
  tabs.hidden = false;
  if (!S.tab) S.tab = defaultTab();
  render();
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
  if (open.some((r) => decisionOf(r.id)?.decision !== "excluded" && !picksOf(r.id).some((p) => p.user_id === D().uid))) return "pick";
  if (revealRaces().some(needsAction)) return "reveal";
  if (open.length) return "pick";
  if (revealRaces().length) return "reveal";
  return "record";
}

// ---------- 画面の振り分け ----------
function render() {
  if (S.naming) return;
  const hg = document.getElementById("helpgoal");   // 使い方の目標金額を設定に合わせる
  if (hg && D()?.settings?.goal_amount) hg.textContent = yen(D().settings.goal_amount);
  tabs.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.tab === S.tab));
  if (S.tab === "pick") app.innerHTML = renderPick();
  else if (S.tab === "reveal") { app.innerHTML = renderReveal(); fillPreviews(); }
  else app.innerHTML = renderRecord();
  tick();
}

// ---------- 1. 指名画面 ----------
function openRaces() {
  return D().races.filter((r) => t(r.deadline) > now() && !decisionOf(r.id)?.revealed).sort(byPost);
}

function renderPick() {
  const open = openRaces();
  if (!open.length) {
    return `<section class="card"><p>いま指名できるレースはありません。</p>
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
    const done = st.find((s) => s.role === role)?.submitted;
    return `<span class="badge ${done ? "ok" : ""}">${esc(p.display_name)} ${done ? "提出済み" : "まだ"}</span>`;
  }).join("");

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
    const rows = numbered.map((h) => {
      const on = selected === h.number;
      const waku = h.waku ?? wakuOf(h.number, numbered.length);
      const sub = [horseSub(h), h.scratched ? "取消・除外" : ""].filter(Boolean).join(" ・ ");
      const place = h.place_odds_min != null ? `複 ${h.place_odds_min}-${h.place_odds_max}` : "";
      return `<label class="horse ${on ? "sel" : ""} ${h.scratched ? "scr" : ""}">
        <input type="radio" name="hn" value="${h.number}" data-act="sel" data-id="${r.id}" ${on ? "checked" : ""} ${h.scratched ? "disabled" : ""}>
        <span class="no ${waku ? `w${waku}` : ""}" title="${waku ? `${waku}枠` : ""}">${h.number}</span>
        <span><span class="hn">${esc(h.horse_name)}${!h.scratched && Number(h.place_odds_min) === 1 ? `<span class="warn-tag">複勝1.0倍：当たっても増えないことがあります</span>` : ""}</span><small>${esc(sub)}</small></span>
        <span class="od">${h.win_odds ?? "-"}<small>${place}</small></span>
      </label>`;
    }).join("");
    const mineText = mine
      ? `<div class="box ok">あなたの提出：${mine.horse_number == null ? "今回は見送る" : `${mine.horse_number}番 ${esc(horseName(r.id, mine.horse_number))}`}<br><span class="muted">締め切り（${hm(r.deadline)}）までは何度でも変更できます。二人の指名は締め切りの時刻に公開されます</span></div>`
      : "";
    const canRefresh = r.race_date === todayJst() && t(r.post_time) > now();
    body = `
      <div class="notice">
        <div class="odds-line">
          <span>オッズ取得：${r.odds_fetched_at ? mdhm(r.odds_fetched_at) : "まだ"}</span>
          ${canRefresh ? `<button class="small" data-act="refreshodds" data-id="${r.id}">オッズ更新</button>` : ""}
        </div>
        ${S.oddsMsg[r.id] ? `<div>${esc(S.oddsMsg[r.id])}</div>` : ""}
        最新のオッズは<a href="${JRA_URL}" target="_blank" rel="noopener">JRA公式サイト</a>で確認してください
      </div>
      <div class="horse muted" style="cursor:default"><span></span><span>馬番</span><span>馬名 / 性齢・騎手</span><span class="od">単勝<small>複勝</small></span></div>
      ${rows}
      <label class="field">理由（必須・相手が納得できるように短く）
        <textarea id="reason" data-id="${r.id}" maxlength="200">${esc(reason)}</textarea>
      </label>
      <p class="error" id="perr"></p>
      <div class="row">
        <button class="primary" data-act="submit" data-id="${r.id}">${selected != null ? `${selected}番で提出` : "馬を選んで提出"}</button>
        <button data-act="skip" data-id="${r.id}">今回は見送る</button>
      </div>
      ${mineText}`;
  }

  return `${chips}
    <section class="card">
      <h2>${raceTitle(r)} ${stTag(r)}</h2>
      ${numbered.length && confirmed ? "" : `<div class="muted">枠順の発表 ${drawInfo(r)}</div>`}
      <div class="muted">${md(r.post_time)} ${esc(r.venue)}${r.race_no}R ・ 発走 ${confirmed ? hm(r.post_time) : "未定"}${field && confirmed ? ` ・ ${field}頭` : ""}${r.course ? ` ・ ${esc(r.course)}` : ""}</div>
      ${confirmed
        ? `<div class="deadline">締め切り ${hm(r.deadline)} まで <span class="cd" data-to="${r.deadline}"></span></div>
           <div class="status">${badges}</div>`
        : `<div class="box gray" style="margin-top:8px">締め切り：出馬表の発表後に確定します（当日15時）</div>`}
      ${body}
    </section>`;
}

// ---------- 2. 発表画面 ----------
function revealRaces() {
  return D().races.filter((r) => {
    const d = decisionOf(r.id);
    const b = betOf(r.id);
    // 今日以降のレースと、まだやること（購入・結果待ち）があるレースだけ。終わったレースは「記録」へ
    return d?.revealed && (r.race_date >= todayJst() || needsAction(r) || (b && b.outcome === "pending"));
  }).sort((a, b) => (needsAction(b) - needsAction(a)) || byPost(b, a));  // やることがあるレースを上に、新しい順
}

function needsAction(r) {
  const d = decisionOf(r.id);
  const b = betOf(r.id);
  return (d?.decision === "match" && !b) || b?.outcome === "pending";
}

function renderReveal() {
  const list = revealRaces();
  if (!list.length) {
    return `<section class="card"><p>発表中のレースはありません。</p>
      <p class="muted">締め切りの時刻になると、ここに二人の指名と理由が一斉に表示されます。</p></section>`;
  }
  return list.map(renderRevealCard).join("");
}

function pickLines(r) {
  return ROLES.map((role) => {
    const p = player(role);
    if (!p) return "";
    const pk = picksOf(r.id).find((x) => x.user_id === p.user_id);
    let head;
    if (!pk) head = "未提出";
    else if (pk.horse_number == null) head = "今回は見送る";
    else head = `${pk.horse_number}番 ${esc(horseName(r.id, pk.horse_number))}`;
    return `<div class="pick"><b>${esc(p.display_name)}：${head}</b>${pk?.reason ? `<span class="muted">${esc(pk.reason)}</span>` : ""}</div>`;
  }).join("");
}

function renderRevealCard(r) {
  const d = decisionOf(r.id);
  const b = betOf(r.id);
  let box;
  if (b) box = betBlock(r, b);
  else if (d.decision === "match") box = `<div class="box ok" id="pv-${r.id}">購入金額を計算中…</div>`;
  else box = `<div class="box gray"><b>${d.decision === "excluded" ? "対象外" : "見送り・持ち越し"}</b><br>${esc(d.note)}</div>`;
  return `<section class="card">
    <h2>${raceTitle(r)} ${stTag(r)}</h2>
    <div class="muted">${md(r.post_time)} ${esc(r.venue)}${r.race_no}R ・ 発走 ${hm(r.post_time)}</div>
    ${pickLines(r)}
    ${box}
  </section>`;
}

async function fillPreviews() {
  for (const r of revealRaces()) {
    const el = document.getElementById(`pv-${r.id}`);
    if (!el) continue;
    try {
      const [p] = await q(sb.rpc("purchase_preview", { r: r.id }));
      if (!p.ok) {
        el.className = "box warn";
        el.innerHTML = `<b>一致：${decisionOf(r.id).horse_number}番</b><br>${esc(p.message)}`;
        continue;
      }
      const late = now() > t(r.post_time) ? `<p class="muted">※発走時刻を過ぎています。押した時刻が記録に残ります。</p>` : "";
      el.innerHTML = `
        <b>購入：${p.horse_number}番の複勝に${yen(p.planned)}</b>
        ${p.fraction ? `<br>端数 ${yen(p.fraction)} は貯金へ` : ""}
        <p class="muted">馬券を買ったら「購入完了」を押してください。</p>
        <label class="field">実際に買った金額（100円単位）
          <input type="number" id="amt-${r.id}" value="${p.planned}" step="100" min="100" max="${p.planned}">
        </label>
        ${late}
        <p class="error" id="berr-${r.id}"></p>
        <div class="row">
          <button class="primary" data-act="buy" data-id="${r.id}">購入完了</button>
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

// ---------- 3. 記録画面 ----------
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
  const over = f.rolling < 100 && !pendingRace
    ? `<div class="box ng">転がし中の資金が100円未満になりました。（端数貯金 ${yen(f.savings)}）</div>` : "";

  const hist = D().races
    .filter((r) => decisionOf(r.id)?.revealed || (decisionOf(r.id)?.decision === "excluded" && t(r.deadline) < now()))
    .sort((a, b) => byPost(b, a));

  return `<section class="card">
      <div class="muted">現在の資金</div>
      <div class="big">${yen(total)}</div>
      <div class="muted">転がし中 ${yen(f.rolling)} ＋ 端数貯金 ${yen(f.savings)}${pendingRace ? `<br>（${esc(shortName(pendingRace.name))} の結果待ち）` : ""}</div>
      ${streak > 0 ? `<div class="koro-banner">${streak}コロ成功中！</div>` : ""}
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
      <h2>これまでのレース</h2>
      ${hist.length ? hist.map(histRow).join("") : `<p class="muted">まだ記録はありません。</p>`}
      <p class="muted">各行を押すと、二人の指名と理由が見られます。</p>
    </section>`;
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
  const late = b?.recorded_late ? ` <span class="badge warn">発走後に記録（${hm(b.recorded_at)}）</span>` : "";
  return `<details class="hist" data-id="${r.id}" ${S.openHist.has(r.id) ? "open" : ""}>
    <summary><span class="htitle"><span class="hname">${md(r.post_time)} ${esc(shortName(r.name))}</span>${gradeBadge(r.grade)}</span>${badge}</summary>
    <div class="muted">${d.decision === "excluded" ? esc(d.note) : `${nums}${money}`}${late}</div>
    ${d.decision === "excluded" ? "" : pickLines(r)}
    ${d.decision !== "excluded" && d.decision !== "match" ? `<p class="muted">${esc(d.note)}</p>` : ""}
    ${top3Block(r.id)}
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
      if (S.data) showNameSetup(true);
      return;
    case "cancelname":
      S.naming = false;
      tabs.hidden = false;
      return render();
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
    case "submit": {
      const n = S.sel[id] !== undefined ? S.sel[id] : picksOf(id).find((p) => p.user_id === D().uid)?.horse_number;
      const reason = val("reason").trim();
      if (n == null) return showErr("perr", "馬を選んでください");
      if (!reason) return showErr("perr", "理由を入力してください");
      return act(async () => {
        await q(sb.from("picks").upsert({ race_id: id, user_id: D().uid, horse_number: n, reason }, { onConflict: "race_id,user_id" }));
        delete S.sel[id]; delete S.draft[id];
      }, "perr");
    }
    case "skip": {
      if (!confirm("このレースは「今回は見送る」で提出します。よろしいですか？")) return;
      const reason = val("reason").trim();
      return act(async () => {
        await q(sb.from("picks").upsert({ race_id: id, user_id: D().uid, horse_number: null, reason }, { onConflict: "race_id,user_id" }));
        delete S.sel[id]; delete S.draft[id];
      }, "perr");
    }
    case "buy": {
      const amt = Number(val(`amt-${id}`));
      if (!amt || amt % 100 !== 0) return showErr(`berr-${id}`, "金額は100円単位で入力してください");
      if (!confirm(`${yen(amt)} 購入したことを記録します。よろしいですか？`)) return;
      return act(() => q(sb.rpc("confirm_purchase", { r: id, p_actual: amt })), `berr-${id}`);
    }
    case "nobuy":
      if (!confirm("馬券を買わなかったことを記録します（資金は持ち越し）。よろしいですか？")) return;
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
