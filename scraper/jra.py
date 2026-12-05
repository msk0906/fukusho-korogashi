"""JRA公式サイト（jra.go.jp）のページを読み取る共通部品。

- アクセスの間隔は必ず3秒以上あけます（サイトに負担をかけないため）。
- 読み取ったデータはデータベースにだけ保存し、どこにも公開しません。
"""
from __future__ import annotations

import datetime as dt
import re
import time

import requests
from bs4 import BeautifulSoup

BASE = "https://www.jra.go.jp"
JST = dt.timezone(dt.timedelta(hours=9))
HEADERS = {"User-Agent": "Mozilla/5.0 (personal use; low-frequency; fukusho-korogashi)"}
WAIT_SECONDS = 3

VENUES = {
    "01": "札幌", "02": "函館", "03": "福島", "04": "新潟", "05": "東京",
    "06": "中山", "07": "中京", "08": "京都", "09": "阪神", "10": "小倉",
}
ROMAN = {"Ⅰ": "1", "Ⅱ": "2", "Ⅲ": "3"}

# 出馬表・オッズ・結果の「入口」ページ
TOP_CARD = ("/JRADB/accessD.html", "pw01dli00/F3")
TOP_RESULT = ("/JRADB/accessS.html", "pw01sli00/AF")
TOP_ENTRY = ("/JRADB/accessT.html", "pw03trl00/29")   # 特別レース登録馬

_last_access = 0.0


def now_jst() -> dt.datetime:
    return dt.datetime.now(JST)


def _wait() -> None:
    global _last_access
    passed = time.time() - _last_access
    if passed < WAIT_SECONDS:
        time.sleep(WAIT_SECONDS - passed)
    _last_access = time.time()


def get_page(path: str, cname: str, post: bool = True) -> BeautifulSoup:
    """JRAのページを1つ取得する。post=False のときは URL に CNAME を付けて開く。"""
    _wait()
    url = BASE + path
    if post:
        res = requests.post(url, data={"cname": cname}, headers=HEADERS, timeout=30)
    else:
        res = requests.get(f"{url}?CNAME={cname}", headers=HEADERS, timeout=30)
    res.raise_for_status()
    res.encoding = "cp932"
    return BeautifulSoup(res.text, "html.parser")


def race_key(cname: str) -> str | None:
    """CNAME からレース番号（20桁：場・年・回・日・R・日付）を取り出す。

    種類の直後の2桁は「10」のほかに「01」のこともある（木曜に馬番が先に発表されるGⅠなど）。
    """
    m = re.search(r"(?:dde|sde|ou)(?:10|01)(\d{20})", cname or "")
    return m.group(1) if m else None


def key_info(key: str) -> dict:
    return {
        "venue": VENUES.get(key[0:2], key[0:2]),
        "race_no": int(key[10:12]),
        "race_date": dt.date(int(key[12:16]), int(key[16:18]), int(key[18:20])),
    }


def _num(text: str | None) -> float | None:
    if not text:
        return None
    m = re.search(r"\d+(?:\.\d+)?", text.replace(",", ""))
    return float(m.group()) if m else None


def _int(text: str | None) -> int | None:
    v = _num(text)
    return int(v) if v is not None else None


def parse_grade_races(soup: BeautifulSoup) -> list[dict]:
    """入口ページの「今週の重賞レース」欄を読み取る。"""
    box = soup.find(id="grade_race")
    races: list[dict] = []
    if not box:
        return races
    for li in box.select("ul.grade_race_unit > li"):
        a = li.select_one("div.cell.main a")
        if not a or "CNAME=" not in a.get("href", ""):
            continue
        cname = a["href"].split("CNAME=", 1)[1]
        key = race_key(cname)
        if not key:
            continue
        txt = a.select_one("span.txt")
        img = txt.select_one("span.grade_icon img") if txt else None
        alt = img.get("alt", "") if img else ""
        src = img.get("src", "") if img else ""
        rn = txt.select_one("span.race_num") if txt else None
        if rn:
            rn.extract()
        name = txt.get_text(strip=True) if txt else ""
        grade = alt
        for k, v in ROMAN.items():
            grade = grade.replace(k, v)
        odds_cname = None
        opt = li.select_one("div.cell.opt a")
        if opt:
            m = re.search(r"'(pw151ou[^']+)'", opt.get("onclick", ""))
            odds_cname = m.group(1) if m else None
        races.append({
            "id": key,
            "cname": cname,
            "odds_cname": odds_cname,
            "numbered": "馬番確定" in a.get_text(),   # 入口ページの「馬番確定」の表示
            "name": name,
            "grade": grade or "重賞",
            "is_jump": ("jg" in src.lower()) or ("J" in alt),
            **key_info(key),
        })
    return races


def _grade_from_img(img) -> tuple[str | None, bool]:
    """重賞アイコンから (グレード, 障害かどうか) を返す。重賞でなければ (None, False)。"""
    if not img:
        return None, False
    alt, src = img.get("alt", ""), img.get("src", "").lower()
    if not re.search(r"_(j?g[123])\.png", src):
        return None, False                    # リステッドなど
    grade = alt
    for k, v in ROMAN.items():
        grade = grade.replace(k, v)
    return grade, "jg" in src


def parse_entry_list(soup: BeautifulSoup) -> list[dict]:
    """特別レース登録馬の入口ページから、重賞の一覧を読み取る（出馬表の発表前用）。"""
    races = []
    for a in soup.find_all("a", onclick=re.compile(r"pw03tde")):
        m = re.search(r"'(pw03tde00(\d{2})(\d{2})(\d{2})(\d{2})(\d{8})/[0-9A-F]+)'", a.get("onclick", ""))
        if not m:
            continue
        grade, jump = _grade_from_img(a.select_one("span.grade_icon img"))
        if not grade:
            continue
        cname, venue, kai, nichi, rno, date = m.groups()
        key = f"{venue}{date[:4]}{kai}{nichi}{rno}{date}"   # 出馬表と同じ形のレース番号
        name_el = a.find(string=True, recursive=False)
        races.append({
            "id": key,
            "entry_cname": cname,
            "name": (name_el or "").strip(),
            "grade": grade,
            "is_jump": jump,
            **key_info(key),
        })
    return races


def parse_entry(soup: BeautifulSoup) -> dict:
    """特別レース登録馬のページ：登録馬（馬名・負担重量）、コース、フルゲート頭数。"""
    course_el = soup.select_one("div.cell.course")
    course = course_el.get_text("", strip=True).replace("コース：", "") if course_el else None
    full_gate = None
    for p in soup.select("p.entry_num"):
        if "出走可能頭数" in p.get_text():
            full_gate = _int(p.select_one("span.num").get_text() if p.select_one("span.num") else p.get_text())
    horses = []
    for td in soup.select("td.horse"):
        a = td.find("a")
        if not a:
            continue
        w = td.find_next_sibling("td")
        horses.append({
            "horse_name": a.get_text(strip=True),
            "number": None,
            "burden_weight": _num(w.get_text()) if w else None,
        })
    return {"course": course, "full_gate": full_gate, "is_jump": bool(course and "障害" in course), "horses": horses}


def _scratched(text: str) -> bool:
    return any(w in text for w in ("取消", "除外"))


def _waku_cell(tr) -> int | None:
    """行の枠番セル（画像の alt「枠1白」など）から枠番を読む。"""
    img = tr.select_one("td.waku img")
    if not img:
        return None
    m = re.search(r"\d", img.get("alt", ""))
    return int(m.group()) if m else None


def waku_of(number: int | None, field: int) -> int | None:
    """枠番が読めなかったときの計算（JRAの枠順の決め方）。"""
    if number is None or field <= 0:
        return None
    if field <= 8:
        return number
    base, extra = divmod(field, 8)
    small = 8 - extra                     # 頭数が base の枠の数
    if number <= small * base:
        return (number - 1) // base + 1
    return small + (number - small * base - 1) // (base + 1) + 1


def parse_card(soup: BeautifulSoup, race_date: dt.date) -> dict:
    """出馬表ページ：発走時刻・コース・出走馬（馬番・馬名・騎手・単勝・人気）。"""
    post_time = None
    tm = soup.select_one("div.cell.time strong")
    if tm:
        m = re.search(r"(\d+)時(\d+)分", tm.get_text())
        if m:
            post_time = dt.datetime.combine(race_date, dt.time(int(m.group(1)), int(m.group(2))), JST)
    course_el = soup.select_one("div.cell.course")
    course = course_el.get_text("", strip=True).replace("コース：", "") if course_el else None

    horses = []
    waku = None
    for td in soup.select("td.horse"):
        tr = td.find_parent("tr")
        name_a = td.select_one("div.name a")
        if not tr or not name_a:
            continue
        waku = _waku_cell(tr) or waku
        num_td = tr.select_one("td.num")
        number = _int(num_td.get_text()) if num_td else None
        jockey_el = tr.select_one("td.jockey p.jockey")
        age_el = tr.select_one("td.jockey p.age")          # 例「牡5/黒鹿」→「牡5」
        odds_el = td.select_one("div.odds span.num")
        pop_el = td.select_one("div.odds span.pop_rank")
        horses.append({
            "horse_name": name_a.get_text(strip=True),
            "number": number,
            "waku": waku if number is not None else None,
            "sex_age": age_el.get_text(strip=True).split("/")[0] if age_el else None,
            "jockey": jockey_el.get_text(" ", strip=True) if jockey_el else None,
            "win_odds": _num(odds_el.get_text()) if odds_el else None,
            "popularity": _int(pop_el.get_text()) if pop_el else None,
            "scratched": _scratched(td.get_text()) or _scratched(num_td.get_text() if num_td else ""),
        })
    return {
        "post_time": post_time,
        "course": course,
        "is_jump": bool(course and "障害" in course),
        "horses": horses,
    }


def parse_odds(soup: BeautifulSoup) -> list[dict]:
    """オッズページ：馬番・馬名・騎手・単勝・複勝（下限〜上限）。人気は単勝の低い順。"""
    rows = []
    waku = None
    for td in soup.select("td.horse"):
        tr = td.find_parent("tr")
        a = td.find("a")
        if not tr or not a:
            continue
        waku = _waku_cell(tr) or waku     # 同じ枠の2頭目は枠のセルがないので、前の値を使う
        num_td = tr.select_one("td.num")
        tan_td = tr.select_one("td.odds_tan")
        fuku_td = tr.select_one("td.odds_fuku")
        jockey_td = tr.select_one("td.jockey")
        age_td = tr.select_one("td.age")
        tan_text = tan_td.get_text(strip=True) if tan_td else ""
        scratched = _scratched(tan_text) or _scratched(tr.get_text())
        mn = fuku_td.select_one("span.min") if fuku_td else None
        mx = fuku_td.select_one("span.max") if fuku_td else None
        rows.append({
            "horse_name": a.get_text(strip=True),
            "number": _int(num_td.get_text()) if num_td else None,
            "waku": waku,
            "sex_age": age_td.get_text(strip=True) if age_td else None,
            "jockey": jockey_td.get_text(" ", strip=True) if jockey_td else None,
            "win_odds": None if scratched else _num(tan_text),
            "place_odds_min": None if scratched else (_num(mn.get_text()) if mn else None),
            "place_odds_max": None if scratched else (_num(mx.get_text()) if mx else None),
            "scratched": scratched,
        })
    ranked = sorted([r for r in rows if r["win_odds"] is not None], key=lambda r: r["win_odds"])
    for i, r in enumerate(ranked, start=1):
        r["popularity"] = i
    for r in rows:
        r.setdefault("popularity", None)
    return rows


def parse_result(soup: BeautifulSoup) -> dict:
    """結果ページ：複勝の払戻金（100円あたり）と、取消・除外の馬番。"""
    payouts: dict[str, int] = {}
    place = soup.select_one("div.refund_area li.place")
    if place:
        for line in place.select("div.line"):
            n = _int(line.select_one("div.num").get_text() if line.select_one("div.num") else "")
            y = _int(line.select_one("div.yen").get_text() if line.select_one("div.yen") else "")
            if n is not None and y is not None:
                payouts[str(n)] = y
    scratched: list[int] = []
    top3: list[dict] = []
    places: dict[str, int] = {}   # 全馬の着順
    for td in soup.select("td.place"):
        tr = td.find_parent("tr")
        if not tr:
            continue
        num_td = tr.select_one("td.num")
        n = _int(num_td.get_text()) if num_td else None
        if _scratched(td.get_text()):
            if n is not None:
                scratched.append(n)
            continue
        place = _int(td.get_text())
        if place is not None and n is not None:
            places[str(n)] = place
        if place is not None and place <= 3 and n is not None:   # 同着があれば4頭以上になることもある
            horse = tr.select_one("td.horse a") or tr.select_one("td.horse")
            jockey = tr.select_one("td.jockey")
            pop = tr.select_one("td.pop")
            top3.append({
                "place": place,
                "number": n,
                "waku": _waku_cell(tr),
                "horse_name": horse.get_text(strip=True) if horse else "",
                "jockey": jockey.get_text(" ", strip=True) if jockey else None,
                "sex_age": age.get_text(strip=True) if (age := tr.select_one("td.age")) else None,
                "popularity": _int(pop.get_text()) if pop else None,
                "place_payout": payouts.get(str(n)),
            })
    # このレースのオッズページの入口（発走後は確定オッズが見られる）
    odds_cname = None
    for a in soup.find_all("a", onclick=re.compile(r"pw151ou")):
        m = re.search(r"'(pw151ou[^']+)'", a.get("onclick", ""))
        if m:
            odds_cname = m.group(1)
            break
    return {"place_payouts": payouts, "scratched": scratched, "top3": top3, "places": places, "odds_cname": odds_cname}
