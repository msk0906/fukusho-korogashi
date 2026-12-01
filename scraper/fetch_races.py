"""今週のJRA重賞と出馬表を登録・更新する。

動くタイミング：木曜17時、金曜20時、毎日8時30分・12時（races.yml）
アクセス数：入口ページ1回 ＋ 重賞1レースにつき1回（3秒以上の間隔）
"""
from __future__ import annotations

import db
import jra


def sync_horses(race_id: str, horses: list[dict]) -> None:
    if not horses:
        return
    names = {h["horse_name"] for h in horses}
    for old in db.select("horses", {"race_id": f"eq.{race_id}", "select": "horse_name"}):
        if old["horse_name"] not in names:  # 出走しなくなった馬を消す
            db.delete("horses", {"race_id": f"eq.{race_id}", "horse_name": f"eq.{old['horse_name']}"})
    db.upsert("horses", [{"race_id": race_id, **h} for h in horses], "race_id,horse_name")


def main() -> None:
    today = jra.now_jst().date()
    top = jra.get_page(*jra.TOP_CARD)
    races = [r for r in jra.parse_grade_races(top) if r["race_date"] >= today]
    print(f"今週の重賞（これから）: {len(races)}レース")

    for r in races:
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
            "course": info["course"],
            "is_jump": r["is_jump"] or info["is_jump"],
            "card_cname": r["cname"],
            "card_fetched_at": jra.now_jst().isoformat(),
        }
        if r["odds_cname"]:
            row["odds_cname"] = r["odds_cname"]
        db.upsert("races", [row], "id")
        sync_horses(r["id"], info["horses"])
        numbered = sum(1 for h in info["horses"] if h["number"] is not None)
        print(f"  {r['race_date']} {r['venue']}{r['race_no']}R {r['name']}（{r['grade']}）"
              f" 発走{info['post_time']:%H:%M} 登録{len(info['horses'])}頭（馬番あり{numbered}頭）")


if __name__ == "__main__":
    main()
