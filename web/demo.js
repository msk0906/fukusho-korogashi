// 検証用（デモ）のデータ。本番のデータベースには一切つながりません。
// index.html?demo で開くと、app.js がこのファイルを Supabase の代わりに使います。
// 入力した指名は、このブラウザのメモリにだけ残り、再読み込みすると元に戻ります。
const H = 3600e3, N = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const jstDate = (ms) => new Date(ms).toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
// 日本時間で「◯日後の hh:mm」
function at(daysLater, hh, mm) {
  const d = jstDate(N + daysLater * 86400e3);
  return Date.parse(`${d}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+09:00`);
}
const race = (id, name, grade, venue, no, post, deadline, extra = {}) => ({
  id, name, grade, venue, race_no: no, post_time: iso(post), deadline: iso(deadline), race_date: jstDate(post),
  post_time_confirmed: true, course: "芝1800m", odds_fetched_at: iso(N - 0.2 * H), ...extra,
});

// 指名受付中（2日後）／締切間近（今から40分後に締め切り）／枠順確定前（3日後）
const races = [
  race("D1", "デモステークス", "G2", "中山", 11, at(2, 15, 40), at(2, 15, 0)),
  race("D2", "サンプルカップ", "G3", "阪神", 11, N + 1.5 * H, N + 40 * 60e3),
  race("D3", "テスト記念", "G1", "中山", 11, at(3, 15, 40), at(3, 15, 0), { post_time_confirmed: false, course: "芝2000m" }),
  race("R1", "見本賞", "G3", "東京", 11, N + 0.5 * H, N - 0.5 * H),
  race("R2", "見本カップ", "G2", "中山", 11, N + 0.7 * H, N - 0.5 * H),
  race("R3", "おためしハンデキャップ", "G3", "阪神", 11, N + 0.6 * H, N - 0.5 * H),
  race("S1", "わかれ道ステークス", "G3", "阪神", 10, N - 2 * H, N - 3 * H),
  race("W1", "結果待ちステークス", "G3", "京都", 11, N - 0.2 * H, N - 1.5 * H),
  race("P4", "未記録カップ", "G3", "東京", 11, N - 26 * H, N - 27 * H),
  race("P1", "練習ステークス", "G2", "京都", 11, N - 3 * 86400e3, N - 3 * 86400e3 - 0.7 * H),
  race("P2", "おためし記念", "G3", "東京", 11, N - 10 * 86400e3, N - 10 * 86400e3 - 0.7 * H),
  race("P3", "見習いカップ", "G3", "阪神", 11, N - 5 * 86400e3, N - 5 * 86400e3 - 0.7 * H),
];
const NAMES = ["サンプルアロー", "テストブリーズ", "ミホンクラウン", "レイダイヤ", "カリノスター", "ダミーウインド", "イメージボルト", "モックライト"];
const SEX = ["牡4", "牝3", "牡5", "セ6", "牝4", "牡3", "牡5", "牝5"];
const WIN = [5.2, 12.0, 1.4, 28.5, 8.9, 15.1, 6.7, 41.3];
const PMIN = [1.8, 3.1, 1.0, 6.0, 2.5, 3.8, 2.0, 8.1];
const PMAX = [2.4, 4.5, 1.1, 9.2, 3.3, 5.6, 2.8, 12.0];
const horses = (rid, numbered) => NAMES.map((n, i) => ({
  race_id: rid, horse_name: n, number: numbered ? i + 1 : null, waku: numbered ? i + 1 : null,
  sex_age: SEX[i], jockey: `騎手${"ABCDEFGH"[i]}`,
  popularity: numbered ? [...WIN].sort((a, b) => a - b).indexOf(WIN[i]) + 1 : null,
  win_odds: numbered ? WIN[i] : null, place_odds_min: numbered ? PMIN[i] : null, place_odds_max: numbered ? PMAX[i] : null,
  scratched: false,
}));
const placesOf = (order) => Object.fromEntries(order.map((n, i) => [String(n), i + 1]));
const top3 = (a, b, c) => [a, b, c].map((n, i) => ({
  place: i + 1, number: n, waku: n, horse_name: NAMES[n - 1], sex_age: SEX[n - 1], jockey: `騎手${"ABCDEFGH"[n - 1]}`,
  popularity: i * 2 + 1, win_odds: WIN[n - 1], place_payout: [180, 320, 250][i],
}));

const ME = "demo-me", BRO = "demo-bro";
const T = {
  players: [
    { user_id: ME, role: "ani", display_name: "あなた", name_set: true },
    { user_id: BRO, role: "otouto", display_name: "相手", name_set: true },
  ],
  races,
  picks: [
    { race_id: "D1", user_id: BRO, horse_number: 5, reason: "（デモ）相手の指名は締め切りまで見えません", confident: true },
    { race_id: "D2", user_id: ME, horse_number: 3, reason: "（デモ）自分の指名は締め切り前でも確認できます", confident: true },
    { race_id: "S1", user_id: ME, horse_number: 2, reason: "差し馬に向く流れ" },
    { race_id: "S1", user_id: BRO, horse_number: 7, reason: "先行有利" },
    { race_id: "W1", user_id: ME, horse_number: 4, reason: "展開が向きそう" },
    { race_id: "W1", user_id: BRO, horse_number: 4, reason: "前走が強かった" },
    { race_id: "R1", user_id: ME, horse_number: 1, reason: "前走の内容が良い", confident: true },
    { race_id: "R1", user_id: BRO, horse_number: 1, reason: "コース実績あり" },
    { race_id: "R2", user_id: ME, horse_number: 5, reason: "馬場が合う" },
    { race_id: "R2", user_id: BRO, horse_number: 5, reason: "枠が良い" },
    { race_id: "R3", user_id: ME, horse_number: 7, reason: "末脚が鋭い", confident: true },
    { race_id: "R3", user_id: BRO, horse_number: null, reason: "荒れそうなので見送り" },
    { race_id: "P4", user_id: ME, horse_number: 6, reason: "調子が良い" },
    { race_id: "P4", user_id: BRO, horse_number: 6, reason: "騎手が得意" },
    { race_id: "P1", user_id: ME, horse_number: 3, reason: "人気でも複勝なら堅い", confident: true },
    { race_id: "P1", user_id: BRO, horse_number: 3, reason: "同じく" },
    { race_id: "P2", user_id: ME, horse_number: 2, reason: "穴狙い" },
    { race_id: "P2", user_id: BRO, horse_number: 2, reason: "調子が上向き" },
    { race_id: "P3", user_id: ME, horse_number: 1, reason: "距離が合う" },
    { race_id: "P3", user_id: BRO, horse_number: 4, reason: "人気がなくても力はある" },
  ],
  bet_settlements: [
    { race_id: "W1", status: "purchased", outcome: "pending", actual_amount: 12000, planned_amount: 12000, fraction: 0, horse_number: 4, post_time: races.find((r) => r.id === "W1").post_time, recorded_by: BRO, recorded_at: iso(N - 0.4 * H), payout: null },
    { race_id: "P2", status: "purchased", outcome: "miss", actual_amount: 10000, planned_amount: 10000, fraction: 0, horse_number: 2, post_time: races.find((r) => r.id === "P2").post_time, recorded_by: BRO, recorded_at: races.find((r) => r.id === "P2").post_time, payout: 0 },
    { race_id: "P1", status: "purchased", outcome: "hit", actual_amount: 10000, planned_amount: 10000, fraction: 0, horse_number: 3, post_time: races.find((r) => r.id === "P1").post_time, recorded_by: BRO, recorded_at: races.find((r) => r.id === "P1").post_time, payout: 32000 },
  ],
  app_settings: { id: 1, initial_amount: 10000, goal_amount: 100000 },
  results: [
    { race_id: "P1", places: placesOf([5, 3, 1, 8, 2, 6, 4, 7]), top3: top3(5, 3, 1), place_payouts: { 5: 180, 3: 320, 1: 250 }, scratched: [] },
    { race_id: "S1", places: placesOf([2, 5, 1, 8, 3, 6, 7, 4]), top3: top3(2, 5, 1), place_payouts: { 2: 180, 5: 320, 1: 250 }, scratched: [] },
    { race_id: "P4", places: placesOf([1, 2, 3, 5, 7, 6, 8, 4]), top3: top3(1, 2, 3), place_payouts: { 1: 180, 2: 320, 3: 250 }, scratched: [] },
    { race_id: "P2", places: placesOf([1, 7, 4, 8, 6, 3, 5, 2]), top3: top3(1, 7, 4), place_payouts: { 1: 180, 7: 320, 4: 250 }, scratched: [] },
    { race_id: "P3", places: placesOf([4, 6, 2, 5, 8, 7, 1, 3]), top3: top3(4, 6, 2), place_payouts: { 4: 180, 6: 320, 2: 250 }, scratched: [] },
  ],
  // おためし記念のハズレのあと、第2回挑戦を始めた例
  restarts: [{ id: 1, started_at: iso(N - 9 * 86400e3), initial_amount: 10000, reason: "bust", ended_amount: 0 }],
  bet_corrections: [], user_settings: [],
  horses: [...horses("P4", true), ...horses("D1", true), ...horses("D2", true), ...horses("D3", false), ...horses("R1", true), ...horses("R2", true), ...horses("R3", true), ...horses("P3", true), ...horses("W1", true), ...horses("S1", true), ...horses("P1", true), ...horses("P2", true)],
};
const RPC = {
  submission_status: () => races.flatMap((r) => T.players.map((p) => ({
    race_id: r.id, role: p.role, submitted: T.picks.some((k) => k.race_id === r.id && k.user_id === p.user_id),
    confident: T.picks.some((k) => k.race_id === r.id && k.user_id === p.user_id && k.confident && k.horse_number != null),
  }))),
  all_decisions: () => [
    { race_id: "S1", revealed: true, decision: "skip", horse_number: null, note: "指名が違うため見送り（2番と7番）（資金は持ち越し）" },
    { race_id: "W1", revealed: true, decision: "match", horse_number: 4, note: "" },
    { race_id: "P4", revealed: true, decision: "match", horse_number: 6, note: "" },
    { race_id: "R2", revealed: true, decision: "match", horse_number: 5, note: "" },
    { race_id: "R3", revealed: true, decision: "skip", horse_number: null, note: "「今回は見送る」を選んだ人がいるため見送り（資金は持ち越し）" },
    { race_id: "R1", revealed: true, decision: "match", horse_number: 1, note: "" },
    { race_id: "P1", revealed: true, decision: "match", horse_number: 3, note: "" },
    { race_id: "P2", revealed: true, decision: "match", horse_number: 2, note: "" },
    { race_id: "P3", revealed: true, decision: "skip", horse_number: null, note: "指名が違うため見送り（1番と4番）（資金は持ち越し）" },
  ],
  // 本番の fund_state と同じ考え方：いちばん新しい再挑戦の後のレースだけで転がし中の金額を出す
  fund_state: () => {
    const last = T.restarts[T.restarts.length - 1];
    let rolling = last ? last.initial_amount : T.app_settings.initial_amount, savings = 0, purchases = 0, hits = 0;
    for (const b of T.bet_settlements.filter((x) => x.status === "purchased" && x.outcome !== "pending").sort((a, c) => Date.parse(a.post_time) - Date.parse(c.post_time))) {
      purchases += 1; savings += b.fraction || 0;
      if (b.outcome === "hit") hits += 1;
      if (last && Date.parse(b.post_time) <= Date.parse(last.started_at)) continue;
      rolling = b.payout + (b.planned_amount - b.actual_amount);
    }
    return [{ rolling, savings, pending_race: null, purchases, hits }];
  },
  start_challenge: (args) => {
    const f = RPC.fund_state()[0];
    T.restarts.push({ id: T.restarts.length + 1, started_at: new Date().toISOString(), initial_amount: args.p_amount, reason: f.rolling < 100 ? "bust" : "retire", ended_amount: f.rolling });
    return args.p_amount;
  },
  request_late_bet: (a) => { T.bet_corrections.push({ race_id: a.r, amount: a.p_amount, requested_by: ME }); return "ok"; },
  resolve_late_bet: (a) => { T.bet_corrections = T.bet_corrections.filter((c) => c.race_id !== a.r); return "ok"; },
  mark_not_purchased: (a) => {
    if (T.results.some((x) => x.race_id === a.r)) T.bet_corrections.push({ race_id: a.r, amount: 0, requested_by: ME });
    else T.bet_settlements.push({ race_id: a.r, status: "not_purchased", outcome: "not_purchased", horse_number: null, post_time: races.find((r) => r.id === a.r).post_time, recorded_by: ME, recorded_at: new Date().toISOString() });
    return "ok";
  },
  confirm_purchase: (a) => {
    const r = races.find((x) => x.id === a.r), d = RPC.all_decisions().find((x) => x.race_id === a.r);
    T.bet_settlements.push({ race_id: a.r, status: "purchased", outcome: "pending", actual_amount: a.p_actual, planned_amount: a.p_actual, fraction: 0, horse_number: d.horse_number, post_time: r.post_time, recorded_by: ME, recorded_at: new Date().toISOString(), payout: null });
    return "ok";
  },
  purchase_preview: (a) => a?.r === "P4" ? [{ ok: false, horse_number: 6, message: "結果が出ているため、購入した場合は事後入力してください（相手の確認が必要です）" }] : a?.r === "R2" ? [{ ok: false, horse_number: 5, message: "先に「見本賞」の購入を記録してください" }] : [{ ok: true, horse_number: 1, planned: 18000, fraction: 0 }],
};
const DEMO_MSG = "検証用の画面なので、この操作は保存されません";

function query(table) {
  let filters = [];
  const rows = () => { const v = T[table] ?? []; return Array.isArray(v) ? v : [v]; };
  const run = () => rows().filter((row) => filters.every((f) => f(row)));
  const b = {
    select: () => b, order: () => b, limit: () => b,
    in: (col, vals) => { filters.push((row) => vals.includes(row[col])); return b; },
    eq: (col, val) => { filters.push((row) => row[col] === val); return b; },
    single: () => { b._single = true; return b; },
    upsert: (row) => {
      if (table === "picks") {
        T.picks = T.picks.filter((k) => !(k.race_id === row.race_id && k.user_id === row.user_id));
        T.picks.push({ ...row });
        return Promise.resolve({ data: null, error: null });
      }
      if (table === "user_settings") { T.user_settings = [{ ...row }]; return Promise.resolve({ data: null, error: null }); }
      return Promise.resolve({ data: null, error: { message: DEMO_MSG } });
    },
    then: (res, rej) => Promise.resolve({ data: b._single ? run()[0] ?? null : run(), error: null }).then(res, rej),
  };
  return b;
}

export function createClient() {
  return {
    from: query,
    rpc: (name, args) => Promise.resolve(RPC[name] ? { data: RPC[name](args || {}), error: null } : { data: null, error: { message: DEMO_MSG } }),
    auth: {
      getSession: async () => ({ data: { session: { demo: true } } }),
      getUser: async () => ({ data: { user: { id: ME } } }),
      onAuthStateChange: () => {},
      signInWithPassword: async () => ({ error: null }),
      signOut: async () => {},
    },
    functions: { invoke: async () => ({ data: { message: "（デモ）オッズは更新されません" }, error: null }) },
  };
}
