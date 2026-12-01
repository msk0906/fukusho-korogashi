"""Supabase（データベース）への読み書き。

GitHub Secrets に入れた次の2つを使います（ファイルには書きません）。
  SUPABASE_URL          … データベースの住所
  SUPABASE_SERVICE_KEY  … 何でもできる鍵（Secret key / service_role key）
"""
from __future__ import annotations

import json
import os

import requests

# 前後の空白・改行を取り除いてから使う（貼り付けミス対策）
URL = os.environ["SUPABASE_URL"].strip().rstrip("/") + "/rest/v1"
KEY = os.environ["SUPABASE_SERVICE_KEY"].strip()


def _headers(extra: dict | None = None) -> dict:
    h = {"apikey": KEY, "Content-Type": "application/json"}
    if KEY.startswith("eyJ"):  # 旧形式の鍵のときだけ必要
        h["Authorization"] = f"Bearer {KEY}"
    if extra:
        h.update(extra)
    return h


def _check(res: requests.Response) -> requests.Response:
    if res.status_code >= 400:
        raise RuntimeError(f"Supabase error {res.status_code}: {res.text}")
    return res


def select(table: str, params: dict) -> list[dict]:
    return _check(requests.get(f"{URL}/{table}", params=params, headers=_headers(), timeout=30)).json()


def upsert(table: str, rows: list[dict], on_conflict: str) -> None:
    if not rows:
        return
    _check(requests.post(
        f"{URL}/{table}",
        params={"on_conflict": on_conflict},
        data=json.dumps(rows, default=str),
        headers=_headers({"Prefer": "resolution=merge-duplicates,return=minimal"}),
        timeout=30,
    ))


def update(table: str, params: dict, values: dict) -> None:
    _check(requests.patch(
        f"{URL}/{table}", params=params, data=json.dumps(values, default=str),
        headers=_headers({"Prefer": "return=minimal"}), timeout=30,
    ))


def update_returning(table: str, params: dict, values: dict) -> list[dict]:
    """条件に合う行だけ更新し、更新できた行を返す（同時実行の取り合い防止に使う）。"""
    return _check(requests.patch(
        f"{URL}/{table}", params=params, data=json.dumps(values, default=str),
        headers=_headers({"Prefer": "return=representation"}), timeout=30,
    )).json()


def delete(table: str, params: dict) -> None:
    _check(requests.delete(f"{URL}/{table}", params=params, headers=_headers(), timeout=30))
