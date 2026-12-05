"""レース結果（複勝の払戻金・取消・除外）を取得する。

動くタイミング：毎日10時10分〜18時55分の15分ごと（results.yml）。
結果待ちのレースがなければ、JRAには一度もアクセスしません。
アクセス数：結果の入口ページ1回 ＋ 結果待ちのレース1つにつき1回
"""
from __future__ import annotations

import datetime as dt

import db
import jra


def main() -> None:
    now = jra.now_jst()
    since = (now.date() - dt.timedelta(days=7)).isoformat()
    races = db.select("races", {
        "race_date": f"gte.{since}",
        "select": "id,name,post_time,odds_cname,results(race_id)",
    })
    waiting = [
        r for r in races
        if not r["results"] and dt.datetime.fromisoformat(r["post_time"]) + dt.timedelta(minutes=10) < now
    ]
    if not waiting:
        print("結果待ちのレースはありません")
        return

    top = {g["id"]: g for g in jra.parse_grade_races(jra.get_page(*jra.TOP_RESULT))}
    for r in waiting:
        g = top.get(r["id"])
        if not g:
            print(f"  まだ結果が載っていません: {r['name']}")
            continue
        res = jra.parse_result(jra.get_page("/JRADB/accessS.html", g["cname"], post=False))
        if not res["place_payouts"]:
            print(f"  払戻金がまだ発表されていません: {r['name']}")
            continue
        # 3着以内の馬に、確定した単勝オッズを付ける（オッズページは発走後に確定オッズになる）
        odds_cname = res["odds_cname"] or r.get("odds_cname")
        if odds_cname and res["top3"]:
            try:
                final = {h["number"]: h["win_odds"] for h in jra.parse_odds(jra.get_page("/JRADB/accessO.html", odds_cname))}
                for h in res["top3"]:
                    h["win_odds"] = final.get(h["number"])
            except Exception as e:  # オッズが取れなくても結果は保存する
                print(f"  確定オッズを取得できませんでした: {e}")
        row = {
            "race_id": r["id"],
            "place_payouts": res["place_payouts"],
            "scratched": res["scratched"],
            "top3": res["top3"],
            "places": res["places"],
            "source": "auto",
            "manual_outcome": None,
            "manual_payout": None,
            "fetched_at": jra.now_jst().isoformat(),
        }
        try:
            db.upsert("results", [row], "race_id")
        except Exception as e:  # places の列がまだないときは、着順なしで保存する
            if "places" not in str(e):
                raise
            row.pop("places")
            db.upsert("results", [row], "race_id")
        print(f"  {r['name']}: 複勝 {res['place_payouts']} 取消・除外 {res['scratched']}")


if __name__ == "__main__":
    main()
