"""レース当日の人気・オッズを更新する。

動くタイミング：毎日9時〜15時の毎時0分（odds.yml）。今日の重賞がなければ何もしません。
アクセス数：今日の重賞1レースにつき1回（オッズの入口がまだ分からないときは＋1回）
"""
from __future__ import annotations

import datetime as dt

import db
import jra


def main() -> None:
    now = jra.now_jst()
    races = db.select("races", {
        "race_date": f"eq.{now.date().isoformat()}",
        "select": "id,name,post_time,odds_cname",
    })
    races = [r for r in races if dt.datetime.fromisoformat(r["post_time"]) > now]
    if not races:
        print("今日、これから発走する重賞はありません")
        return

    if any(not r["odds_cname"] for r in races):
        top = {g["id"]: g for g in jra.parse_grade_races(jra.get_page(*jra.TOP_CARD))}
        for r in races:
            if not r["odds_cname"] and r["id"] in top and top[r["id"]]["odds_cname"]:
                r["odds_cname"] = top[r["id"]]["odds_cname"]
                db.update("races", {"id": f"eq.{r['id']}"}, {"odds_cname": r["odds_cname"]})

    for r in races:
        if not r["odds_cname"]:
            print(f"  オッズのページがまだありません: {r['name']}")
            continue
        rows = jra.parse_odds(jra.get_page("/JRADB/accessO.html", r["odds_cname"]))
        if not rows:
            print(f"  オッズを読み取れませんでした: {r['name']}")
            continue
        db.upsert("horses", [{"race_id": r["id"], **h} for h in rows], "race_id,horse_name")
        db.update("races", {"id": f"eq.{r['id']}"}, {"odds_fetched_at": jra.now_jst().isoformat()})
        print(f"  {r['name']}: {len(rows)}頭のオッズを更新")


if __name__ == "__main__":
    main()
