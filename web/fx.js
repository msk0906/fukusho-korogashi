// 遊び心の演出：雪玉ころがし（記録）・意見一致（発表）・目標達成（全画面）
// 「一度だけ」の演出は、見たかどうかをこの端末（localStorage）に覚えておく

const R = (a, b) => a + Math.random() * (b - a);
const KEY = (k) => "fx:" + k;
export const seen = (k) => { try { return localStorage.getItem(KEY(k)) === "1"; } catch { return false; } };
export const markSeen = (k) => { try { localStorage.setItem(KEY(k), "1"); } catch { /* 保存できなくても演出は出す */ } };

// ---------- 馬（横向き・走る脚つき） ----------
export function horseSvg({ body = "#BA7517", mane = "#633806", zek = "#E24B4A", w = 58 } = {}) {
  return `<svg class="fx-horse" width="${w}" height="${Math.round(w * 0.83)}" viewBox="0 0 60 50" aria-hidden="true">
    <path d="M10 22 Q2 24 3 34 Q8 28 12 26 Z" fill="${mane}"/>
    <rect class="lb" x="14" y="27" width="4" height="17" rx="2" fill="${mane}"/>
    <rect class="lf" x="34" y="27" width="4" height="17" rx="2" fill="${mane}"/>
    <ellipse cx="25" cy="24" rx="15" ry="8" fill="${body}"/>
    <rect class="lf" x="18" y="27" width="4" height="17" rx="2" fill="${body}"/>
    <rect class="lb" x="38" y="27" width="4" height="17" rx="2" fill="${body}"/>
    <path d="M34 20 L44 7 L50 10 L42 26 Z" fill="${body}"/>
    <ellipse cx="50" cy="12" rx="7" ry="4.2" transform="rotate(25 50 12)" fill="${body}"/>
    <path d="M44 7 L45 1 L48 6 Z" fill="${mane}"/>
    <path d="M34 19 Q38 10 44 6 L42 11 Q38 15 36 21 Z" fill="${mane}"/>
    <circle cx="49" cy="10" r="1.1" fill="#2C2C2A"/>
    <rect x="22" y="15" width="8" height="5" rx="2" fill="${zek}"/>
  </svg>`;
}

// 「自信あり！」ボタンの炎
const flameRow = (n, h, color, step) => Array.from({ length: n }, (_, i) => {
  const x = (i * 360) / n - 6, p = 360 / n + 12, y = 68 - h * (i % 2 ? 1 : 0.75);
  return `<path d="M${x} 70 Q${x + p * 0.05} ${y + 20} ${x + p * 0.5} ${y} Q${x + p * 0.55} ${y + 16} ${x + p * 0.75} ${y + 18} Q${x + p} ${y + 36} ${x + p} 70Z" fill="${color}" style="animation-delay:-${((i * step) % 1).toFixed(2)}s"/>`;
}).join("");
export const flamesSvg = () => `<svg class="conf-fire" viewBox="0 0 360 68" preserveAspectRatio="none" aria-hidden="true">${flameRow(8, 64, "#A32D2D", 0.37)}${flameRow(9, 50, "#D85A30", 0.29)}${flameRow(11, 30, "#EF9F27", 0.41)}</svg>`;

// ---------- 2. 雪玉ころがし（スタートから目標までを20段階。段階が上がるほど雪玉が大きく、馬が速い。5段階ごとに馬が1頭増える） ----------
const TITLES = ["雪のひとつぶ", "ちびダルマ", "ころころ雪玉", "転がり始め", "ころがり加速",
  "坂道スノーボール", "雪だるま見習い", "一人前の雪だるま", "雪だるま親方", "大玉ころがし",
  "勢いづく大玉", "止まらない大雪玉", "山を下る大雪玉", "谷を越える大雪玉", "雪崩注意報",
  "雪崩警報", "大雪崩", "山ごと大雪崩", "目標は目の前", "伝説の大雪崩"];
const TEAM = [
  {}, { body: "#854F0B", mane: "#412402", zek: "#378ADD" },
  { body: "#B4B2A9", mane: "#5F5E5A", zek: "#639922" }, { body: "#444441", mane: "#2C2C2A", zek: "#EF9F27" },
];
// 資金の段階（1〜20）。スタートで1、目標達成で20。1段階ごとに同じ倍率で上がる
export function snowStage(total, start, goal) {
  if (total >= goal) return 20;
  if (!(total > start) || !(start > 0)) return 1;
  return Math.min(19, 1 + Math.floor((19 * Math.log(total / start)) / Math.log(goal / start) + 1e-9));
}

export function snowRun(n, stage) {
  const size = Math.round(10 + ((stage - 1) * 80) / 19);
  const dur = 7 - (stage - 1) * 0.18;
  const team = TEAM.slice(0, Math.ceil(stage / 5)).reverse();
  // 1分ごとの再描画で走りが最初に戻らないよう、時刻から位置を合わせる
  const delay = -((Date.now() / 1000) % dur);
  return `<div class="snow-track" aria-hidden="true"><div class="snow-ground"></div>
      <div class="snow-runner" style="animation-duration:${dur}s;animation-delay:${delay.toFixed(2)}s">
        ${team.map((h) => horseSvg(h)).join("")}<div class="snowball" style="width:${size}px;height:${size}px"></div>
      </div></div>
    <div class="koro-banner">${n > 0 ? `${n}コロ成功中！` : "これから転がす"} <span class="koro-title">${TITLES[stage - 1]}</span></div>`;
}

// ---------- 全画面の重ね表示 ----------
function overlay(onClose) {
  document.querySelector(".fx-overlay")?.remove();
  const ov = document.createElement("div");
  ov.className = "fx-overlay";
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    ov.classList.add("out");
    setTimeout(() => { ov.remove(); onClose?.(); }, 250);
  };
  ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest("[data-fx-close]")) close(); });
  document.body.appendChild(ov);
  return { ov, close };
}
export const fxOpen = () => !!document.querySelector(".fx-overlay");

const COLORS = ["#E24B4A", "#EF9F27", "#639922", "#378ADD", "#D4537E", "#7F77DD", "#FAC775"];
function confetti(n, fallPx) {
  let h = "";
  for (let i = 0; i < n; i++) {
    const w = R(5, 9);
    h += `<i class="fx-conf" style="width:${w.toFixed(1)}px;height:${(Math.random() < 0.3 ? w : w * 1.7).toFixed(1)}px;left:${R(0, 100).toFixed(1)}%;background:${COLORS[i % 7]};${Math.random() < 0.3 ? "border-radius:50%;" : ""}--x:${R(-60, 60).toFixed(0)}px;--y:${(fallPx + R(0, 100)).toFixed(0)}px;--r:${R(-900, 900).toFixed(0)}deg;--d:${R(1.8, 3.2).toFixed(2)}s;--dl:${R(0, 1.4).toFixed(2)}s"></i>`;
  }
  return h;
}
function fireworks(list) {
  let h = "";
  for (const [x, y, d, c] of list) {
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2, r = R(50, 85);
      h += `<i class="fx-spark" style="left:${x}%;top:${y}%;background:${c};--x:${(Math.cos(a) * r).toFixed(0)}px;--y:${(Math.sin(a) * r).toFixed(0)}px;--dl:${d}s"></i>`;
    }
  }
  return h;
}

// ---------- 1. 意見一致（炎が燃え上がり、馬券師が馬券を握りしめて叫ぶ） ----------
function bakenshiSvg(number) {
  return `<svg class="fx-bakenshi" viewBox="0 0 96 110" aria-hidden="true">
    <path d="M22 110 Q22 70 48 68 Q74 70 74 110 Z" fill="#5F5E5A"/>
    <path d="M40 70 L48 84 L56 70 Z" fill="#F1EFE8"/>
    <g class="fx-fist"><path d="M66 78 Q78 60 80 40" stroke="#5F5E5A" stroke-width="10" fill="none" stroke-linecap="round"/>
      <circle cx="80" cy="36" r="7" fill="#F5C4B3"/>
      <g transform="rotate(-18 82 24)"><rect x="72" y="14" width="22" height="13" rx="1.5" fill="#fff" stroke="#3B6D11" stroke-width="1.2"/>
        <text x="83" y="23.5" text-anchor="middle" font-size="7" fill="#3B6D11">複 ${number}</text></g></g>
    <path d="M30 78 Q20 92 26 104" stroke="#5F5E5A" stroke-width="10" fill="none" stroke-linecap="round"/>
    <rect x="14" y="90" width="20" height="16" rx="1" fill="#F1EFE8" stroke="#B4B2A9" transform="rotate(-10 24 98)"/>
    <circle cx="48" cy="50" r="16" fill="#F5C4B3"/>
    <path d="M31 46 Q32 30 48 30 Q66 30 66 44 L70 46 L31 47 Z" fill="#888780"/>
    <path d="M40 50 L45 52 M51 52 L56 50" stroke="#2C2C2A" stroke-width="2" stroke-linecap="round"/>
    <ellipse cx="48" cy="58" rx="5" ry="4" fill="#791F1F"/>
    <rect x="62" y="40" width="2.5" height="16" rx="1" fill="#E24B4A" transform="rotate(20 63 48)"/>
  </svg>`;
}

// title・horse はエスケープ済みの文字を渡す
export function playMatch({ title, number, horse }, onClose) {
  const { ov, close } = overlay(onClose);
  let fire = "";
  for (let i = 0; i < 11; i++) {
    const w = R(40, 72);
    fire += `<div class="fx-flame" style="left:${(i * 9.5 - 6).toFixed(1)}%;width:${w.toFixed(0)}px;height:${(w * 2.4).toFixed(0)}px;--dl:${R(0, 0.35).toFixed(2)}s;--f:${R(0.18, 0.32).toFixed(2)}s"><i></i><i></i></div>`;
  }
  for (let i = 0; i < 18; i++) {
    fire += `<i class="fx-ember" style="left:${R(0, 100).toFixed(0)}%;--x:${R(-30, 30).toFixed(0)}px;--d:${R(1.2, 2.2).toFixed(2)}s;--dl:${R(0.4, 2).toFixed(2)}s"></i>`;
  }
  ov.innerHTML = `<div class="fx-panel fx-match" role="dialog" aria-label="意見一致">
      <div class="fx-fire">${fire}</div>
      <div class="fx-match-body">
        <div class="fx-race">${title}</div>
        <div class="fx-banner">
          <div class="fx-stamp fx-big" style="animation-delay:.35s">意見一致！</div>
          <div class="fx-slide" style="animation-delay:.7s">${number}番 ${horse}で、いざ勝負！</div>
        </div>
      </div>
      <div class="fx-bubble">きたーっ！</div>
      ${bakenshiSvg(number)}
      <button class="small fx-close" data-fx-close>閉じる</button>
    </div>`;
  setTimeout(close, 7000);
}

// 一致しなかったとき（意見が割れた・見送る・未提出）：二人の指名と理由。title・lines・note はエスケープ済み
export function playSplit({ title, lines = "", head = "意見が割れた…", note = "今回は見送り" }, onClose) {
  const { ov, close } = overlay(onClose);
  ov.classList.add("light");
  ov.innerHTML = `<div class="fx-panel fx-split" role="dialog" aria-label="${head}" data-fx-close>
      <div class="fx-race">${title}</div>
      <div class="fx-pks">${lines}</div>
      <div class="fx-stamp fx-split-big" style="animation-delay:.3s">${head}</div>
      <div class="fx-slide" style="animation-delay:.6s">${note}</div>
      <div class="fx-tap">画面を押すと閉じます</div>
    </div>`;
  setTimeout(close, 6000);
}

// ---------- 6. 目標達成（複数頭が競り合い、二人の馬が雪玉と1着でゴール） ----------
const LANES = [
  { body: "#444441", mane: "#2C2C2A", zek: "#378ADD", y: 44, w: 40 },
  { body: "#D3D1C7", mane: "#888780", zek: "#639922", y: 66, w: 44 },
  { body: "#BA7517", mane: "#633806", zek: "#E24B4A", y: 88, w: 48, me: true },
  { body: "#854F0B", mane: "#412402", zek: "#EF9F27", y: 112, w: 52 },
  { body: "#5F5E5A", mane: "#2C2C2A", zek: "#7F77DD", y: 134, w: 54 },
];

export function playGoal({ chNo, amount, goal, maxKoro, days }, onClose) {
  const { ov } = overlay(onClose);
  ov.innerHTML = `<div class="fx-panel fx-goal" role="dialog" aria-label="目標達成">
      <div class="fx-course">
        <div class="fx-turf"></div><div class="fx-rail top"></div><div class="fx-rail bottom"></div>
        <div class="fx-post"></div><div class="fx-post-head"></div>
        <div class="fx-field">${LANES.map((l) => `<div class="fx-lane" style="top:${Math.round(l.y - l.w * 0.83 + 10)}px">${horseSvg(l)}${l.me ? `<div class="snowball" style="width:16px;height:16px;margin-left:-4px"></div>` : ""}</div>`).join("")}</div>
        <div class="fx-callout"></div>
      </div>
      <div class="fx-goal-text"></div>
    </div>`;
  const panel = ov.querySelector(".fx-goal");
  const lanes = [...ov.querySelectorAll(".fx-lane")];
  const fin = panel.clientWidth * 0.78;
  const prof = LANES.map((l) => ({ end: l.me ? 1.04 : R(0.86, 0.98), wob: R(0, 6), ph: R(0, 6) }));
  const t0 = performance.now(), D = 3200;
  const step = (t) => {
    if (!ov.isConnected) return;
    const p = Math.min(1, (t - t0) / D);
    lanes.forEach((e, i) => {
      // 二人の馬は直線の後半でぐいっと伸びる
      const base = LANES[i].me ? (p < 0.7 ? p * 0.92 : 0.644 + (p - 0.7) * 1.32) : p;
      const x = -70 + (fin + 30) * base * prof[i].end + Math.sin(p * 8 + prof[i].ph) * prof[i].wob;
      e.style.transform = `translateX(${x.toFixed(1)}px)`;
    });
    if (p < 1) requestAnimationFrame(step);
    else finish();
  };
  requestAnimationFrame(step);

  const finish = () => {
    ov.querySelector(".fx-callout").innerHTML = `<div class="fx-stamp fx-first">1着 ゴール！</div>`;
    setTimeout(() => {
      if (!ov.isConnected) return;
      ov.querySelector(".fx-goal-text").innerHTML = `
        <div class="fx-slide fx-sub">${chNo === 1 ? "初挑戦で" : `${chNo}回目の挑戦で`}</div>
        <div class="fx-stamp fx-gold" style="animation-delay:.2s">ゴール板を駆け抜けた！</div>
        <div class="fx-count">0円</div>
        <div class="fx-slide fx-sub" style="animation-delay:1.5s">目標 ${goal.toLocaleString()}円 達成 ・ 最大 ${maxKoro}コロ ・ ${days}日</div>
        <button class="fx-slide fx-goal-close" style="animation-delay:1.9s" data-fx-close>閉じる</button>`;
      panel.insertAdjacentHTML("beforeend", fireworks([[50, 15, 0, "#FAC775"], [20, 10, 0.4, "#ED93B1"], [80, 12, 0.7, "#85B7EB"], [30, 40, 1.1, "#97C459"], [72, 40, 1.4, "#F09595"]]) + confetti(110, 440));
      requestAnimationFrame(() => panel.classList.add("go"));
      const el = ov.querySelector(".fx-count"), c0 = performance.now() + 200;
      const count = (t) => {
        const p = Math.max(0, Math.min(1, (t - c0) / 1300));
        el.textContent = Math.round(amount * (1 - Math.pow(1 - p, 3))).toLocaleString() + "円";
        if (p < 1 && ov.isConnected) requestAnimationFrame(count);
      };
      requestAnimationFrame(count);
    }, 500);
  };
}

// ---------- 6・7・8. レース結果（的中・ハズレ・返還） ----------
// 二人の馬の走り方：pos(p) = end × (p + a × sin(πp))。a が正だと前で粘る、負だと後ろから伸びる
const PATTERNS = {
  1: [{ a: 0.15, label: "逃げ切り！" }, { a: -0.12, label: "差し切り！" }, { a: -0.25, label: "追い込み一気！" },
      { a: 0.05, label: "ハナ差の大接戦！", close: true }, { a: 0.08, label: "好位から抜け出し！" }],
  2: [{ a: 0.18, label: "逃げ粘って2着！" }, { a: -0.22, label: "追い込むも2着！" }, { a: 0, label: "ハナ差の2着！", close: true }],
  3: [{ a: 0.15, label: "粘って3着！" }, { a: -0.22, label: "大外から3着！" }, { a: -0.08, label: "滑り込みの3着！" }],
};
const MEDAL = { 1: ["#FAC775", "#412402"], 2: ["#D3D1C7", "#2C2C2A"], 3: ["#F0997B", "#4A1B0C"] };
const yenStr = (n) => `${Math.round(n).toLocaleString()}円`;

function coins(n) {
  let h = "";
  for (let i = 0; i < n; i++) h += `<i class="fx-coin" style="left:${R(0, 94).toFixed(0)}%;--d:${R(1.4, 2.2).toFixed(2)}s;--dl:${R(0.3, 2.4).toFixed(2)}s"></i>`;
  return h;
}

function raceCourse() {
  return `<div class="fx-course">
      <div class="fx-turf"></div><div class="fx-rail top"></div><div class="fx-rail bottom"></div>
      <div class="fx-post"></div><div class="fx-post-head"></div>
      <div class="fx-field">${LANES.map((l) => `<div class="fx-lane" style="top:${Math.round(l.y - l.w * 0.83 + 10)}px">${horseSvg(l)}${l.me ? `<div class="snowball" style="width:16px;height:16px;margin-left:-4px"></div>` : ""}</div>`).join("")}</div>
      <div class="fx-callout"></div>
    </div>`;
}

// 二人の馬が rank 着に入るレースを走らせ、終わったら done()
function runRace(ov, panel, rank, done) {
  const list = PATTERNS[rank];
  const pat = list[Math.floor(Math.random() * list.length)];
  const ends = pat.close ? [1.04, 1.034, 1.0, 0.93, 0.89] : [1.06, 1.02, 0.98, 0.92, 0.88];
  const others = ends.filter((_, i) => i !== rank - 1).sort(() => Math.random() - 0.5);
  let k = 0;
  const prof = LANES.map((l) => ({ end: l.me ? ends[rank - 1] : others[k++], wob: R(0, 5), ph: R(0, 6) }));
  const lanes = [...ov.querySelectorAll(".fx-lane")];
  const fin = panel.clientWidth * 0.78;
  const t0 = performance.now(), D = 3400;
  const step = (t) => {
    if (!ov.isConnected) return;
    const p = Math.min(1, (t - t0) / D);
    lanes.forEach((e, i) => {
      const pos = LANES[i].me ? p + pat.a * Math.sin(Math.PI * p) : p;
      const x = -70 + (fin + 20) * pos * prof[i].end + Math.sin(p * 8 + prof[i].ph) * prof[i].wob * (1 - p);
      e.style.transform = `translateX(${x.toFixed(1)}px)`;
    });
    if (p < 1) { requestAnimationFrame(step); return; }
    ov.querySelector(".fx-field").classList.add("stop");
    const [bg, fg] = MEDAL[rank];
    ov.querySelector(".fx-callout").innerHTML = `<div class="fx-stamp fx-rank" style="background:${bg};color:${fg}">${pat.label}</div>`;
    setTimeout(() => { if (ov.isConnected) done(); }, 700);
  };
  requestAnimationFrame(step);
}

// 的中：title・horse はエスケープ済み。rank は 1〜3（わからなければ null）、odds は複勝の倍率
export function playHit({ title, number, horse, rank, odds, stake, payout, koro }, onClose) {
  const { ov } = overlay(onClose);
  ov.innerHTML = `<div class="fx-panel fx-goal fx-hit" role="dialog" aria-label="的中">
      <div class="fx-rays"></div>
      ${rank ? raceCourse() : ""}
      <div class="fx-goal-text"><div class="fx-sub">${title} ・ ${number}番 ${horse}</div></div>
      <div class="fx-flash"></div>
    </div>`;
  const panel = ov.querySelector(".fx-hit");
  const show = () => {
    const [bg, fg] = MEDAL[rank] || MEDAL[3];
    ov.querySelector(".fx-goal-text").innerHTML = `
      <div class="fx-hanko"><span class="fx-hanko-icon">🎯</span>的中</div>
      <div class="fx-slide fx-hit-line" style="animation-delay:.5s">${title}　${number}番　${horse}${rank ? `　<span class="fx-place" style="background:${bg};color:${fg}">${rank}着</span>` : ""}</div>
      ${odds ? `<div class="fx-slide fx-odds" style="animation-delay:.65s">複勝 <b>${odds.toFixed(1)}倍</b></div>` : ""}
      <div class="fx-slide fx-sub" style="animation-delay:.8s;margin-top:10px">払い戻し</div>
      <div class="fx-slide fx-payline" style="animation-delay:.8s"><span class="from">${yenStr(stake)}</span><span class="fx-arrow">→</span><span class="to">${yenStr(stake)}</span></div>
      ${koro ? `<div class="fx-slide fx-koro" style="animation-delay:2.4s">${koro}コロ達成！ 雪玉がまた転がった</div>` : ""}
      <button class="fx-slide fx-goal-close" style="animation-delay:2.6s" data-fx-close>閉じる</button>`;
    setTimeout(() => { panel.classList.remove("fx-shake"); void panel.offsetWidth; panel.classList.add("fx-shake"); }, 350);
    panel.insertAdjacentHTML("beforeend", coins(40)
      + fireworks([[50, 10, 0.3, "#FAC775"], [18, 8, 0.6, "#ED93B1"], [82, 10, 0.9, "#85B7EB"], [30, 30, 1.2, "#97C459"], [70, 28, 1.5, "#F09595"], [50, 20, 1.9, "#FAC775"]])
      + confetti(100, 500));
    requestAnimationFrame(() => panel.classList.add("go"));
    const el = ov.querySelector(".fx-payline .to"), c0 = performance.now() + 1100;
    const count = (t) => {
      if (!el.isConnected) return;
      const p = Math.max(0, Math.min(1, (t - c0) / 1300));
      el.textContent = yenStr(stake + (payout - stake) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(count); else el.classList.add("fx-pop");
    };
    requestAnimationFrame(count);
  };
  if (rank) runRace(ov, panel, rank, show); else show();
}

function manSvg(arms, face, extra = "") {
  return `<svg class="fx-man" viewBox="0 0 96 110" aria-hidden="true">
    <path d="M22 110 Q22 70 48 68 Q74 70 74 110 Z" fill="#5F5E5A"/><path d="M40 70 L48 84 L56 70 Z" fill="#F1EFE8"/>
    ${arms}<circle cx="48" cy="50" r="16" fill="#F5C4B3"/>
    <path d="M31 46 Q32 30 48 30 Q66 30 66 44 L70 46 L31 47 Z" fill="#888780"/>
    ${face}<rect x="62" y="40" width="2.5" height="16" rx="1" fill="#E24B4A" transform="rotate(20 63 48)"/>${extra}</svg>`;
}

// ハズレ：雪玉が坂から転げ落ちて割れ、馬券師が馬券を破る
export function playMiss({ title, number, horse }, onClose) {
  const { ov } = overlay(onClose);
  let scraps = "", chunks = "";
  for (let i = 0; i < 40; i++) scraps += `<i class="fx-scrap" style="left:${R(0, 100).toFixed(0)}%;--x:${R(-40, 40).toFixed(0)}px;--r:${R(-600, 600).toFixed(0)}deg;--d:${R(2, 3.4).toFixed(2)}s;--dl:${R(1.6, 3).toFixed(2)}s"></i>`;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, s = R(8, 16).toFixed(0);
    chunks += `<i class="fx-chunk" style="width:${s}px;height:${s}px;--x:${(Math.cos(a) * R(20, 45)).toFixed(0)}px;--y:${(Math.sin(a) * R(10, 30) - 10).toFixed(0)}px"></i>`;
  }
  ov.innerHTML = `<div class="fx-panel fx-miss" role="dialog" aria-label="ハズレ">
      <svg class="fx-slope" viewBox="0 0 360 200" preserveAspectRatio="none" aria-hidden="true"><path d="M0 60 L200 60 L240 200 L0 200 Z" fill="#B5D4F4"/></svg>
      <div class="fx-fallball"><div class="snowball" style="width:40px;height:40px;animation:none"></div></div>
      <div class="fx-chunks">${chunks}</div>${scraps}
      <div class="fx-miss-text">
        <div class="fx-stamp fx-miss-big" style="animation-delay:.9s">ハズレ…</div>
        <div class="fx-slide" style="animation-delay:1.2s">${title} ・ ${number}番 ${horse}</div>
        <div class="fx-slide" style="animation-delay:1.3s">雪玉が坂から転げ落ちてしまった</div>
      </div>
      <div class="fx-man-wrap right">${manSvg(
        `<path d="M30 78 Q30 60 40 52" stroke="#5F5E5A" stroke-width="10" fill="none" stroke-linecap="round"/><path d="M66 78 Q66 60 56 52" stroke="#5F5E5A" stroke-width="10" fill="none" stroke-linecap="round"/>
         <g class="fx-halfL"><rect x="36" y="40" width="12" height="14" fill="#fff" stroke="#3B6D11" stroke-width="1.2"/></g><g class="fx-halfR"><rect x="48" y="40" width="12" height="14" fill="#fff" stroke="#3B6D11" stroke-width="1.2"/></g>`,
        `<path d="M40 49 L45 51 M51 51 L56 49" stroke="#2C2C2A" stroke-width="2" stroke-linecap="round"/><path d="M42 60 Q48 55 54 60" stroke="#791F1F" stroke-width="2.5" fill="none" stroke-linecap="round"/>`)}</div>
      <div class="fx-say miss fx-slide" style="animation-delay:1.8s">なんでや…</div>
      <button class="small fx-close" data-fx-close>閉じる</button>
    </div>`;
}

// 返還：馬券師が胸をなでおろす
export function playRefund({ title, number, horse, amount }, onClose) {
  const { ov, close } = overlay(onClose);
  ov.innerHTML = `<div class="fx-panel fx-refund" role="dialog" aria-label="返還">
      <div class="fx-refund-text">
        <div class="fx-stamp fx-safe">セーフ…</div>
        <div class="fx-slide" style="animation-delay:.4s">${title} ・ ${number}番 ${horse}</div>
        <div class="fx-slide" style="animation-delay:.5s">${yenStr(amount)} 返還</div>
        <div class="fx-slide" style="animation-delay:.7s">雪玉はそのまま。コロ数も変わりません</div>
      </div>
      <div class="fx-man-wrap center fx-sigh">${manSvg(
        `<path d="M30 78 Q20 92 26 104" stroke="#5F5E5A" stroke-width="10" fill="none" stroke-linecap="round"/><path d="M66 80 Q60 92 48 90" stroke="#5F5E5A" stroke-width="10" fill="none" stroke-linecap="round"/><circle cx="46" cy="90" r="6" fill="#F5C4B3"/>`,
        `<path d="M40 51 Q43 48 46 51 M50 51 Q53 48 56 51" stroke="#2C2C2A" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M44 59 Q48 61 52 59" stroke="#791F1F" stroke-width="2" fill="none" stroke-linecap="round"/>`,
        `<path class="fx-sweat" d="M64 38 Q67 44 64 46 Q61 44 64 38 Z" fill="#85B7EB"/>`)}</div>
      <div class="fx-say refund fx-slide" style="animation-delay:1s">ふぅ…</div>
      <button class="small fx-close" data-fx-close>閉じる</button>
    </div>`;
  setTimeout(close, 6000);
}

// ---------- 16. 季節の着せ替え（ヘッダーに降るもの） ----------
const SEASONS = {
  winter: { c: ["#fff"], shape: "50%", sz: [4, 8], border: "0.5px solid #b5d4f4" },
  spring: { c: ["#F4C0D1", "#FBEAF0", "#ED93B1"], shape: "80% 0 80% 0", sz: [7, 10] },
  summer: { c: ["#FAC775", "#EF9F27"], shape: "50%", sz: [5, 8] },
  autumn: { c: ["#D85A30", "#EF9F27", "#993C1D"], shape: "0 70% 0 70%", sz: [8, 12] },
};
export function seasonLayer(month) {
  const key = month === 12 || month <= 2 ? "winter" : month <= 5 ? "spring" : month <= 8 ? "summer" : "autumn";
  const s = SEASONS[key];
  let h = "";
  for (let i = 0; i < 16; i++) {
    const z = R(s.sz[0], s.sz[1]).toFixed(1);
    h += `<i class="fx-flake" style="left:${R(0, 100).toFixed(0)}%;width:${z}px;height:${z}px;background:${s.c[i % s.c.length]};border-radius:${s.shape};${s.border ? `border:${s.border};` : ""}--x:${R(-20, 20).toFixed(0)}px;--r:${R(-360, 360).toFixed(0)}deg;--d:${R(3, 6).toFixed(1)}s;--dl:${(-R(0, 6)).toFixed(1)}s"></i>`;
  }
  return `<div class="fx-season" aria-hidden="true">${h}</div>`;
}
