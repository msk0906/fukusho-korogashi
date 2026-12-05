"""レース当日の人気・オッズを更新する。

動くタイミング：毎日9時〜15時45分の15分ごと（odds.yml）。今日の重賞がなければ何もしません。
5分ルール：前回取りに行ってから5分たっていないレースは取りに行きません
          （画面の「オッズ更新」ボタンと合わせて、JRAへのアクセスを抑えるため）。
アクセス数：今日の重賞1レースにつき1回（オッズの入口がまだ分からないときは＋1回）
"""
from __future__ import annotations

import datetime as dt

import db
import jra

COOLDOWN = dt.timedelta(minutes=5)


def claim(race_id: str) -> bool:
    """5分ルールを守れるときだけ「今から取りに行く」印を付ける。"""
    now_utc = dt.datetime.now(dt.timezone.utc)
    limit = (now_utc - COOLDOWN).isoformat()
    rows = db.update_returning(
        "races",
        {"id": f"eq.{race_id}", "or": f"(odds_claimed_at.is.null,odds_claimed_at.lt.{limit})", "select": "id"},
        {"odds_claimed_at": now_utc.isoformat()},
    )
    return bool(rows)


def main() -> None:
    now = jra.now_jst()
    tomorrow = (now.date() + dt.timedelta(days=1)).isoformat()
    races = db.select("races", {
        "and": f"(race_date.gte.{now.date().isoformat()},race_date.lte.{tomorrow})",   # 前日発売のレースも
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
        if not claim(r["id"]):
            print(f"  5分以内に取得済みのためスキップ: {r['name']}")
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
