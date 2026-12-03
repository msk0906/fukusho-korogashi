"""今週のJRA重賞と出馬表を登録・更新する。

動くタイミング：毎日7時〜21時45分の15分ごと（races.yml）
JRAに負担をかけないための決まり：
  - 出馬表：レース当日と前日は毎回、それより先のレースは3時間に1回だけ取りに行く
    （「馬番確定」と出ているのに馬番が未登録のレースは、3時間たっていなくてもすぐ取りに行く）
  - 特別レース登録馬：前回から3時間たったときだけ取りに行く（1日5回程度）

1. 出馬表が出ている重賞（木曜16時頃〜）
   → 出馬表から、発走時刻・馬番・枠番・騎手などを登録します。
2. まだ出馬表が出ていない重賞（日曜夜〜木曜）
   → 「特別レース登録馬」ページから、レース名・登録馬・負担重量を登録します。
     発走時刻はまだ分からないので仮の値（15時40分）を入れ、「未確定」の印を付けます。

アクセス数：入口ページ2回 ＋ 重賞1レースにつき1回（3秒以上の間隔）
"""
from __future__ import annotations

import datetime as dt
import os

import db
import jra

PROVISIONAL_POST = dt.time(15, 40)   # 発走時刻が分かるまでの仮の値
FAR_INTERVAL = dt.timedelta(hours=3)  # 2日以上先のレースの出馬表を取りに行く間隔
ENTRY_INTERVAL = dt.timedelta(hours=3)  # 特別レース登録馬を取りに行く間隔（1日5回程度）


def recently_fetched(race_ids: list[str]) -> dict[str, dt.datetime]:
    """出馬表を最後に取得した時刻（レース番号 → 時刻）。"""
    if not race_ids:
        return {}
    rows = db.select("races", {"id": f"in.({','.join(race_ids)})", "select": "id,card_fetched_at"})
    return {r["id"]: dt.datetime.fromisoformat(r["card_fetched_at"]) for r in rows if r.get("card_fetched_at")}


def has_numbers(race_id: str) -> bool:
    """馬番がもう登録されているか。"""
    return bool(db.select("horses", {"race_id": f"eq.{race_id}", "number": "not.is.null", "select": "race_id", "limit": "1"}))


def sync_horses(race_id: str, horses: list[dict]) -> None:
    if not horses:
        return
    names = {h["horse_name"] for h in horses}
    for old in db.select("horses", {"race_id": f"eq.{race_id}", "select": "horse_name"}):
        if old["horse_name"] not in names:  # 出走しなくなった馬を消す
            db.delete("horses", {"race_id": f"eq.{race_id}", "horse_name": f"eq.{old['horse_name']}"})
    db.upsert("horses", [{"race_id": race_id, **h} for h in horses], "race_id,horse_name")


def register_from_cards(today: dt.date) -> set[str]:
    """出馬表が出ている重賞を登録する。登録したレース番号を返す。"""
    top = jra.get_page(*jra.TOP_CARD)
    races = [r for r in jra.parse_grade_races(top) if r["race_date"] >= today]
    print(f"出馬表が出ている重賞（これから）: {len(races)}レース")
    done = set()
    last = recently_fetched([r["id"] for r in races])
    now = jra.now_jst()
    for r in races:
        far = (r["race_date"] - today).days >= 2
        recent = r["id"] in last and now - last[r["id"]] < FAR_INTERVAL
        if far and recent and not (r["numbered"] and not has_numbers(r["id"])):
            done.add(r["id"])
            print(f"  {r['name']}: 3時間以内に取得済み（2日以上先のため）")
            continue
        card = jra.get_page("/JRADB/accessD.html", r["cname"], post=False)
        info = jra.parse_card(card, r["race_date"])
        if not info["post_time"]:
            print(f"  発走時刻が読み取れないためスキップ: {r['name']}")
            continue
        row = {
            "id": r["id"],
            "race_date": r["race_date"].isoformat(),
            "venue": r["venue"],
            "race_no": r["race_no"],
            "name": r["name"],
            "grade": r["grade"],
            "post_time": info["post_time"].isoformat(),
            "post_time_confirmed": True,
            "course": info["course"],
            "is_jump": r["is_jump"] or info["is_jump"],
            "card_cname": r["cname"],
            "card_fetched_at": jra.now_jst().isoformat(),
        }
        if r["odds_cname"]:
            row["odds_cname"] = r["odds_cname"]
        db.upsert("races", [row], "id")
        sync_horses(r["id"], info["horses"])
        done.add(r["id"])
        numbered = sum(1 for h in info["horses"] if h["number"] is not None)
        print(f"  {r['race_date']} {r['venue']}{r['race_no']}R {r['name']}（{r['grade']}）"
              f" 発走{info['post_time']:%H:%M} 登録{len(info['horses'])}頭（馬番あり{numbered}頭）")
    return done


def register_from_entries(today: dt.date, skip: set[str]) -> None:
    """まだ出馬表が出ていない重賞を、特別レース登録馬から登録する。"""
    top = jra.get_page(*jra.TOP_ENTRY)
    races = [r for r in jra.parse_entry_list(top) if r["race_date"] >= today and r["id"] not in skip]
    if not races:
        print("特別登録の段階の重賞: なし")
        return
    ids = ",".join(r["id"] for r in races)
    confirmed = {x["id"] for x in db.select("races", {"id": f"in.({ids})", "post_time_confirmed": "eq.true", "select": "id"})}
    for r in races:
        if r["id"] in confirmed:      # 出馬表の情報が入っているレースは上書きしない
            continue
        info = jra.parse_entry(jra.get_page("/JRADB/accessT.html", r["entry_cname"]))
        post = dt.datetime.combine(r["race_date"], PROVISIONAL_POST, jra.JST)
        db.upsert("races", [{
            "id": r["id"],
            "race_date": r["race_date"].isoformat(),
            "venue": r["venue"],
            "race_no": r["race_no"],
            "name": r["name"],
            "grade": r["grade"],
            "post_time": post.isoformat(),
            "post_time_confirmed": False,
            "course": info["course"],
            "full_gate": info["full_gate"],
            "is_jump": r["is_jump"] or info["is_jump"],
            "entry_fetched_at": jra.now_jst().isoformat(),
        }], "id")
        sync_horses(r["id"], info["horses"])
        print(f"  （特別登録）{r['race_date']} {r['venue']}{r['race_no']}R {r['name']}（{r['grade']}）"
              f" 登録{len(info['horses'])}頭 フルゲート{info['full_gate']}頭")


def main() -> None:
    now = jra.now_jst()
    today = now.date()
    done = register_from_cards(today)
    # 登録馬は1日のうちにほとんど変わらないので、前回から3時間たったときだけ取りに行く
    # （手動実行のときは、時間に関係なく取りに行く）
    manual = os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
    rows = db.select("app_settings", {"id": "eq.1", "select": "entry_checked_at"})
    checked = rows[0].get("entry_checked_at") if rows else None
    if manual or not checked or now - dt.datetime.fromisoformat(checked) >= ENTRY_INTERVAL:
        register_from_entries(today, done)
        db.update("app_settings", {"id": "eq.1"}, {"entry_checked_at": now.isoformat()})
    else:
        print("特別レース登録馬：前回から3時間たっていないため、この回は取りに行きません")


if __name__ == "__main__":
    main()
