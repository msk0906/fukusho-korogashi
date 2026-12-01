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

// ---------- 2. 雪玉ころがし（コロ数で雪玉が大きく、馬が速く） ----------
const TITLES = ["ちびダルマ", "ころころ雪玉", "転がり始め", "坂道スノーボール", "雪だるま見習い", "大玉ころがし",
  "止まらない大雪玉", "止まらない大雪玉", "雪崩注意報", "雪崩注意報", "伝説の大雪崩"];
export const koroTitle = (n) => TITLES[Math.min(Math.max(n, 0), 10)];

export function snowRun(n) {
  const k = Math.min(Math.max(n, 0), 10);
  const size = Math.round(10 + k * 8);
  const dur = k ? 7 - k * 0.35 : 11;
  // 1分ごとの再描画で走りが最初に戻らないよう、時刻から位置を合わせる
  const delay = -((Date.now() / 1000) % dur);
  return `<div class="snow-track" aria-hidden="true"><div class="snow-ground"></div>
      <div class="snow-runner" style="animation-duration:${dur}s;animation-delay:${delay.toFixed(2)}s;--g:${k ? ".32s" : ".6s"}">
        ${horseSvg()}<div class="snowball" style="width:${size}px;height:${size}px;animation-duration:${k ? 1 : 2.4}s"></div>
      </div></div>
    <div class="koro-banner">${n > 0 ? `${n}コロ成功中！` : "これから転がす"} <span class="koro-title">${koroTitle(n)}</span></div>`;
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

// 意見が割れたとき（控えめ）
export function playSplit({ title }, onClose) {
  const { ov, close } = overlay(onClose);
  ov.classList.add("light");
  ov.innerHTML = `<div class="fx-panel fx-split" data-fx-close>
      <div class="fx-race">${title}</div>
      <div class="fx-slide">意見が割れた…今回は見送り</div>
    </div>`;
  setTimeout(close, 2600);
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
