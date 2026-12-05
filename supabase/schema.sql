-- =====================================================================
-- 複勝ころがし データベース設計
-- 使い方：Supabase の「SQL Editor」にこのファイルの中身をすべて貼り付けて
--         「Run」を押します。何度実行しても壊れないように作っています。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 表（テーブル）
-- ---------------------------------------------------------------------

-- 設定（初期資金・目標金額）。1行だけの表です。
create table if not exists public.app_settings (
  id             int primary key default 1 check (id = 1),
  initial_amount int not null default 10000,
  goal_amount    int not null default 100000
);
insert into public.app_settings (id) values (1) on conflict do nothing;
alter table public.app_settings add column if not exists entry_checked_at timestamptz;  -- 登録馬を最後に確認した時刻

-- 利用者（兄と弟の2人だけ）。Supabaseのログイン利用者と結びつけます。
create table if not exists public.players (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  role         text not null unique check (role in ('ani', 'otouto')),
  display_name text not null,
  name_set     boolean not null default false   -- 表示名を自分で決めたか
);
alter table public.players add column if not exists name_set boolean not null default false;

-- レース（JRAの重賞）。id は JRA のレース番号（20桁）です。
create table if not exists public.races (
  id              text primary key,
  race_date       date not null,
  venue           text not null,
  race_no         int  not null,
  name            text not null,
  grade           text not null,
  post_time       timestamptz not null,
  deadline        timestamptz not null,          -- 自動計算（下の仕組みを参照）
  course          text,
  is_jump         boolean not null default false,
  card_cname      text,                          -- JRAの出馬表ページの場所
  odds_cname      text,                          -- JRAのオッズページの場所
  odds_fetched_at timestamptz,                   -- オッズを取得した時刻
  odds_claimed_at timestamptz,                   -- オッズを取りに行き始めた時刻（5分ルール用）
  card_fetched_at timestamptz,
  updated_at      timestamptz not null default now()
);
alter table public.races add column if not exists odds_claimed_at timestamptz;
-- 出馬表の発表前（特別登録の段階）は発走時刻が仮の値。確定したら true
alter table public.races add column if not exists post_time_confirmed boolean not null default true;
alter table public.races add column if not exists full_gate int;   -- フルゲート（出走可能頭数）

-- 出走馬（出馬表）
create table if not exists public.horses (
  race_id        text not null references public.races(id) on delete cascade,
  horse_name     text not null,
  number         int,                            -- 馬番（発表前は空）
  waku           int,                            -- 枠番（1〜8）
  jockey         text,
  popularity     int,
  win_odds       numeric,
  place_odds_min numeric,
  place_odds_max numeric,
  scratched      boolean not null default false, -- 出走取消・競走除外
  primary key (race_id, horse_name)
);
alter table public.horses add column if not exists waku int;
alter table public.horses add column if not exists burden_weight numeric;   -- 負担重量
alter table public.horses add column if not exists sex_age text;            -- 性別・馬齢（例「牡5」）
alter table public.races add column if not exists entry_fetched_at timestamptz;  -- 登録馬を取得した時刻

-- 指名（相手には公開まで見えない）
create table if not exists public.picks (
  race_id      text not null references public.races(id) on delete cascade,
  user_id      uuid not null references public.players(user_id),
  horse_number int,                              -- 空 = 「今回は見送る」
  reason       text not null default '',
  submitted_at timestamptz not null default now(),
  primary key (race_id, user_id)
);
alter table public.picks add column if not exists confident boolean not null default false;  -- 「自信あり！」

-- 購入の記録（「購入完了」「買わなかった」ボタンで作られる）
create table if not exists public.bets (
  race_id        text primary key references public.races(id) on delete cascade,
  horse_number   int  not null,
  status         text not null check (status in ('purchased', 'not_purchased')),
  stake_before   int,          -- 購入時点の転がし資金
  planned_amount int,          -- 購入予定額（100円単位）
  actual_amount  int,          -- 実際に買った金額
  fraction       int,          -- 端数（貯金へ）
  recorded_by    uuid references public.players(user_id),
  recorded_at    timestamptz not null default now()
);

alter table public.bets add column if not exists entered_after boolean not null default false;  -- 事後入力
alter table public.bets add column if not exists confirmed_by uuid references public.players(user_id);  -- 事後入力を確認した人

-- 購入の事後入力の申請（相手が確認するまでの間だけ残る。確認されるまで資金には入らない）
create table if not exists public.bet_corrections (
  race_id      text primary key references public.races(id) on delete cascade,
  amount       int  not null,               -- 0 = 「買わなかった」
  requested_by uuid not null references public.players(user_id),
  requested_at timestamptz not null default now()
);

-- 設定（利用者ごと）
create table if not exists public.user_settings (
  user_id   uuid primary key references public.players(user_id) on delete cascade,
  effects   boolean not null default true,    -- 全画面の演出
  season    boolean not null default true,    -- 季節の飾り
  start_tab text not null default 'auto' check (start_tab in ('auto', 'pick', 'reveal', 'record'))
);

-- レース結果（自動取得。失敗したときは手入力）
create table if not exists public.results (
  race_id        text primary key references public.races(id) on delete cascade,
  place_payouts  jsonb not null default '{}'::jsonb,  -- 例 {"8":170,"9":150,"16":150}（100円あたり）
  scratched      int[] not null default '{}',          -- 取消・除外の馬番
  source         text not null default 'auto' check (source in ('auto', 'manual')),
  manual_outcome text check (manual_outcome in ('hit', 'miss', 'refund')),
  manual_payout  int,
  fetched_at     timestamptz not null default now()
);
-- 3着以内の馬（着順・馬番・枠番・馬名・騎手・人気・単勝オッズ・複勝の払戻金）
alter table public.results add column if not exists top3 jsonb;
-- 全馬の着順（例 {"7":5,"3":1}）。結果タブで「何着だったか」を出すのに使う
alter table public.results add column if not exists places jsonb;

-- ---------------------------------------------------------------------
-- 2. 締め切りの自動計算
--    全レース当日15時（発走が15時より前の珍しいレースだけ、買う時間を残すため発走の1時間前）
-- ---------------------------------------------------------------------
create or replace function public.set_deadline() returns trigger
language plpgsql as $$
declare
  local_post timestamp := new.post_time at time zone 'Asia/Tokyo';
begin
  if local_post::time <= time '15:00' then
    new.deadline := new.post_time - interval '1 hour';
  else
    new.deadline := (local_post::date + time '15:00') at time zone 'Asia/Tokyo';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists races_deadline on public.races;
create trigger races_deadline before insert or update on public.races
  for each row execute function public.set_deadline();

-- ---------------------------------------------------------------------
-- 3. 判定用の関数
-- ---------------------------------------------------------------------

-- ログインしている人が兄か弟か
create or replace function public.is_player() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from players where user_id = auth.uid())
$$;

-- 公開されたか（締め切りを過ぎた。二人とも提出しても、締め切りまでは非公開）
create or replace function public.is_revealed(r text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select now() >= deadline from races where id = r), false)
$$;

-- 指名の入力チェック（締め切り・公開後の変更禁止・馬番・理由）
create or replace function public.check_pick() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not is_player() then
    raise exception '利用者として登録されていません';
  end if;
  new.user_id := auth.uid();
  new.submitted_at := now();
  if not coalesce((select post_time_confirmed from races where id = new.race_id), false)
     or not exists (select 1 from horses h where h.race_id = new.race_id and h.number is not null) then
    raise exception '枠順（馬番）の確定前のため、まだ指名できません';
  end if;
  if is_revealed(new.race_id) then
    raise exception '締め切りを過ぎたため変更できません';
  end if;
  if new.horse_number is not null then
    if not exists (select 1 from horses h
                   where h.race_id = new.race_id and h.number = new.horse_number and not h.scratched) then
      raise exception 'その馬番は選べません';
    end if;
    if length(btrim(coalesce(new.reason, ''))) = 0 then
      raise exception '理由を入力してください';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists picks_check on public.picks;
create trigger picks_check before insert or update on public.picks
  for each row execute function public.check_pick();

-- 提出状況（提出済みか・「自信あり！」かだけ。馬番は返さない）
drop function if exists public.submission_status();
create function public.submission_status()
returns table (race_id text, role text, submitted boolean, confident boolean)
language sql stable security definer set search_path = public as $$
  select r.id, p.role,
         exists (select 1 from picks k where k.race_id = r.id and k.user_id = p.user_id),
         exists (select 1 from picks k where k.race_id = r.id and k.user_id = p.user_id
                 and k.confident and k.horse_number is not null)
  from races r cross join players p
  where is_player()
    and r.race_date >= (now() at time zone 'Asia/Tokyo')::date - 7
$$;

-- レースの判定（対象外／公開前／見送り／一致）
create or replace function public.race_decision(r text)
returns table (revealed boolean, decision text, horse_number int, note text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_variable
declare
  rc   races%rowtype;
  fs   int;
  cnt  int;
  cntn int;
  mn   int;
  mx   int;
  scr  boolean;
begin
  select * into rc from races where races.id = r;
  if not found then return; end if;
  revealed := is_revealed(r);

  if rc.is_jump then
    decision := 'excluded'; note := '障害レースのため対象外';
    return next; return;
  end if;
  select count(*) into fs from horses h
   where h.race_id = r and h.number is not null and not h.scratched;
  -- 購入したあとの取消で7頭以下になっても、購入済みのレースは対象のまま
  if fs between 1 and 7 and not exists (select 1 from bets b where b.race_id = r) then
    decision := 'excluded'; note := format('出走%s頭（7頭以下）のため対象外', fs);
    return next; return;
  end if;
  if not revealed then
    decision := 'pending'; note := '公開前';
    return next; return;
  end if;

  select count(*), count(k.horse_number), min(k.horse_number), max(k.horse_number)
    into cnt, cntn, mn, mx
    from picks k where k.race_id = r;

  if cnt = 0 then
    decision := 'skip'; note := '二人とも指名なし（見送り・資金は持ち越し）';
  elsif cnt < 2 then
    decision := 'skip'; note := '締め切りまでに提出しなかった人がいるため見送り（資金は持ち越し）';
  elsif cntn < 2 then
    decision := 'skip'; note := '「今回は見送る」を選んだ人がいるため見送り（資金は持ち越し）';
  elsif mn <> mx then
    decision := 'skip'; note := format('指名が違うため見送り（%s番と%s番）（資金は持ち越し）', mn, mx);
  else
    select h.scratched into scr from horses h where h.race_id = r and h.number = mn;
    if coalesce(scr, false) then
      decision := 'skip'; note := '指名馬が出走取消・競走除外のため見送り（資金は持ち越し）';
    else
      decision := 'match'; horse_number := mn; note := format('%s番で一致', mn);
    end if;
  end if;
  return next;
end $$;

-- すべてのレースの判定（画面表示用）
create or replace function public.all_decisions()
returns table (race_id text, revealed boolean, decision text, horse_number int, note text)
language sql stable security definer set search_path = public as $$
  select r.id, d.revealed, d.decision, d.horse_number, d.note
  from races r cross join lateral race_decision(r.id) d
  where is_player()
$$;

-- ---------------------------------------------------------------------
-- 4. 購入結果の精算（ビュー＝計算結果を表のように見せる仕組み）
-- ---------------------------------------------------------------------
create or replace view public.bet_settlements with (security_invoker = true) as
select
  b.race_id, r.post_time, b.status, b.horse_number,
  b.stake_before, b.planned_amount, b.actual_amount, b.fraction,
  b.recorded_by, b.recorded_at,
  (b.recorded_at > r.post_time) as recorded_late,
  case
    when b.status = 'not_purchased'                 then 'not_purchased'
    when x.race_id is null                          then 'pending'
    when x.source = 'manual'                        then x.manual_outcome
    when b.horse_number = any (x.scratched)         then 'refund'
    when x.place_payouts ? b.horse_number::text     then 'hit'
    else 'miss'
  end as outcome,
  case
    when b.status = 'not_purchased' or x.race_id is null then null
    when x.source = 'manual' then
      case x.manual_outcome when 'refund' then b.actual_amount
                            when 'hit'    then x.manual_payout
                            else 0 end
    when b.horse_number = any (x.scratched)     then b.actual_amount
    when x.place_payouts ? b.horse_number::text then
      (x.place_payouts ->> b.horse_number::text)::int * b.actual_amount / 100
    else 0
  end as payout,
  b.entered_after
from bets b
join races r on r.id = b.race_id
left join results x on x.race_id = b.race_id;

-- 再挑戦（ハズレで0円になったとき、またはリタイアしたときに、初期資金を入れ直す）
create table if not exists public.restarts (
  id             bigserial primary key,
  started_at     timestamptz not null default now(),   -- この時刻より後に発走するレースから新しい挑戦
  initial_amount int not null,                         -- 新しい挑戦の初期資金
  reason         text not null check (reason in ('bust', 'retire')),  -- bust=ハズレで0円 / retire=リタイア
  ended_amount   int not null default 0,               -- 前の挑戦が終わったときの転がし中の資金
  created_by     uuid default auth.uid()
);

-- 現在の資金（転がし中の金額・端数貯金・回数）
--   転がし中の金額は、いちばん新しい再挑戦の後のレースだけで計算する。端数貯金と回数は全期間
create or replace function public.fund_state()
returns table (rolling int, savings int, pending_race text, purchases int, hits int, refunds int, misses int)
language plpgsql stable security definer set search_path = public as $$
declare
  s record;
  restart_at timestamptz;
  restart_amt int;
begin
  if not is_player() then raise exception '利用者として登録されていません'; end if;
  select a.initial_amount into rolling from app_settings a where a.id = 1;
  select x.started_at, x.initial_amount into restart_at, restart_amt from restarts x order by x.started_at desc limit 1;
  if restart_at is not null then rolling := restart_amt; end if;
  savings := 0; purchases := 0; hits := 0; refunds := 0; misses := 0; pending_race := null;
  for s in select * from bet_settlements bs where bs.status = 'purchased' order by bs.post_time, bs.race_id loop
    purchases := purchases + 1;
    savings := savings + coalesce(s.fraction, 0);
    if restart_at is not null and s.post_time <= restart_at then   -- 前の挑戦のレース：回数だけ数える
      if s.outcome = 'hit' then hits := hits + 1;
      elsif s.outcome = 'refund' then refunds := refunds + 1;
      elsif s.outcome = 'miss' then misses := misses + 1;
      end if;
      continue;
    end if;
    if s.outcome = 'pending' then
      pending_race := s.race_id;
      rolling := s.planned_amount;           -- 結果待ち
      exit;
    end if;
    rolling := s.payout + (s.planned_amount - s.actual_amount);
    if s.outcome = 'hit' then hits := hits + 1;
    elsif s.outcome = 'refund' then refunds := refunds + 1;
    else misses := misses + 1;
    end if;
  end loop;
  return next;
end $$;

-- 購入予定額の計算（画面の「購入：○番の複勝に○円」）
create or replace function public.purchase_preview(r text)
returns table (ok boolean, message text, rolling int, planned int, fraction int, horse_number int)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_variable
declare
  rc races%rowtype;
  d  record;
  f  record;
  earlier text;
begin
  if not is_player() then raise exception '利用者として登録されていません'; end if;
  ok := false;
  select * into rc from races where races.id = r;
  if not found then message := 'レースが見つかりません'; return next; return; end if;
  select * into d from race_decision(r);
  if d.decision <> 'match' then message := d.note; return next; return; end if;
  horse_number := d.horse_number;
  if exists (select 1 from bets b where b.race_id = r) then
    message := 'すでに記録済みです'; return next; return;
  end if;
  if exists (select 1 from bet_settlements bs
              where bs.status = 'purchased' and bs.outcome = 'pending'
                and (bs.post_time, bs.race_id) < (rc.post_time, rc.id)) then
    message := '前のレースの結果が出てから金額が決まります'; return next; return;
  end if;
  select x.name into earlier from races x
   where (x.post_time, x.id) < (rc.post_time, rc.id)
     and x.post_time > rc.post_time - interval '30 days'
     and not exists (select 1 from bets b where b.race_id = x.id)
     and (select dd.decision from race_decision(x.id) dd) = 'match'
   order by x.post_time, x.id limit 1;
  if earlier is not null then
    message := format('先に「%s」の購入を記録してください', earlier); return next; return;
  end if;
  if exists (select 1 from bet_corrections) then
    message := '事後入力の確認待ちのため、まだ購入を記録できません'; return next; return;
  end if;
  select * into f from fund_state();
  rolling  := f.rolling;
  planned  := (f.rolling / 100) * 100;
  fraction := f.rolling - planned;
  if planned < 100 then
    message := '資金が100円未満のため購入できません'; return next; return;
  end if;
  if exists (select 1 from results x where x.race_id = r) then
    message := '結果が出ているため、購入した場合は事後入力してください（相手の確認が必要です）'; return next; return;
  end if;
  ok := true;
  message := format('%s番の複勝に%s円', horse_number, planned);
  return next;
end $$;

-- 「購入完了」ボタン
create or replace function public.confirm_purchase(r text, p_actual int default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  p   record;
  amt int;
begin
  select * into p from purchase_preview(r);
  if not p.ok then raise exception '%', p.message; end if;
  amt := coalesce(p_actual, p.planned);
  if amt < 100 or amt % 100 <> 0 or amt > p.planned then
    raise exception '購入額は100円単位で、%円以下にしてください', p.planned;
  end if;
  insert into bets (race_id, horse_number, status, stake_before, planned_amount, actual_amount, fraction, recorded_by)
  values (r, p.horse_number, 'purchased', p.rolling, p.planned, amt, p.fraction, auth.uid());
  return format('%s番の複勝 %s円 を記録しました', p.horse_number, amt);
end $$;

-- 「買わなかった」ボタン
create or replace function public.mark_not_purchased(r text)
returns text
language plpgsql security definer set search_path = public as $$
declare
  d record;
begin
  if not is_player() then raise exception '利用者として登録されていません'; end if;
  select * into d from race_decision(r);
  if d.decision <> 'match' then raise exception '%', d.note; end if;
  if exists (select 1 from bets b where b.race_id = r) then raise exception 'すでに記録済みです'; end if;
  if exists (select 1 from bet_corrections k where k.race_id = r) then raise exception '事後入力の確認待ちです'; end if;
  -- 結果が出たあとは、相手が確認するまで確定しない
  if exists (select 1 from results x where x.race_id = r) then
    if exists (select 1 from bet_corrections) then raise exception 'ほかの事後入力が確認待ちです'; end if;
    insert into bet_corrections (race_id, amount, requested_by) values (r, 0, auth.uid());
    return '「買わなかった」を入力しました（相手の確認待ち）';
  end if;
  insert into bets (race_id, horse_number, status, recorded_by)
  values (r, d.horse_number, 'not_purchased', auth.uid());
  return '購入しなかったことを記録しました（資金は持ち越し）';
end $$;

-- 記録の取り消し（結果が出る前だけ）
create or replace function public.undo_bet(r text)
returns text
language plpgsql security definer set search_path = public as $$
declare
  pt timestamptz;
begin
  if not is_player() then raise exception '利用者として登録されていません'; end if;
  if exists (select 1 from results x where x.race_id = r) then
    raise exception '結果が出ているため取り消せません';
  end if;
  select post_time into pt from races where id = r;
  if exists (select 1 from bets b join races x on x.id = b.race_id
              where (x.post_time, x.id) > (pt, r) and b.status = 'purchased') then
    raise exception 'あとのレースの購入記録があるため取り消せません';
  end if;
  delete from bets where race_id = r;
  return '記録を取り消しました';
end $$;

-- 購入の事後入力（結果が出たあと。相手が確認すると確定する）
--   入力できるかを調べ、そのレースの時点の資金を返す
create or replace function public.late_bet_check(r text, p_amount int)
returns table (horse int, stake int)
language plpgsql stable security definer set search_path = public as $$
declare
  rc races%rowtype;
  b  bets%rowtype;
  d  record;
begin
  if not is_player() then raise exception '利用者として登録されていません'; end if;
  select * into rc from races where races.id = r;
  if not found then raise exception 'レースが見つかりません'; end if;
  if not exists (select 1 from results x where x.race_id = r) then
    raise exception '結果が出る前は「購入完了」から記録してください';
  end if;
  if exists (select 1 from restarts x where x.started_at >= rc.post_time) then
    raise exception '前の挑戦のレースは入力できません';
  end if;
  select * into d from race_decision(r);
  select * into b from bets where bets.race_id = r;
  if d.decision = 'match' then horse := d.horse_number;
  elsif b.race_id is not null then horse := b.horse_number;
  else raise exception '%', d.note;
  end if;
  if exists (select 1 from bets k join races x on x.id = k.race_id
              where k.status = 'purchased' and (x.post_time, x.id) > (rc.post_time, rc.id)) then
    raise exception 'あとのレースの購入記録があるため入力できません';
  end if;
  if exists (select 1 from bet_settlements bs
              where bs.status = 'purchased' and bs.outcome = 'pending'
                and (bs.post_time, bs.race_id) < (rc.post_time, rc.id)) then
    raise exception '前のレースの結果が出てから入力してください';
  end if;
  if exists (select 1 from races x
              where (x.post_time, x.id) < (rc.post_time, rc.id)
                and x.post_time > rc.post_time - interval '30 days'
                and not exists (select 1 from bets k where k.race_id = x.id)
                and (select dd.decision from race_decision(x.id) dd) = 'match') then
    raise exception '先に、前のレースの購入を記録してください';
  end if;
  if b.status = 'purchased' then stake := b.stake_before;
  else select f.rolling into stake from fund_state() f;
  end if;
  if p_amount is null or p_amount < 100 or p_amount % 100 <> 0 or p_amount > (stake / 100) * 100 then
    raise exception '購入額は100円単位で、%円以下にしてください', (stake / 100) * 100;
  end if;
  return next;
end $$;

create or replace function public.request_late_bet(r text, p_amount int)
returns text
language plpgsql security definer set search_path = public as $$
begin
  perform * from late_bet_check(r, p_amount);
  if exists (select 1 from bet_corrections) then raise exception 'ほかの事後入力が確認待ちです'; end if;
  insert into bet_corrections (race_id, amount, requested_by) values (r, p_amount, auth.uid());
  return '事後入力しました（相手の確認待ち）';
end $$;

-- 確認（相手だけ）／違います（相手）・取り下げ（入力した人）
create or replace function public.resolve_late_bet(r text, p_ok boolean)
returns text
language plpgsql security definer set search_path = public as $$
declare
  k bet_corrections%rowtype;
  c record;
begin
  if not is_player() then raise exception '利用者として登録されていません'; end if;
  select * into k from bet_corrections x where x.race_id = r for update;
  if not found then raise exception '確認待ちの事後入力がありません'; end if;
  if p_ok is not true then
    delete from bet_corrections x where x.race_id = r;
    return '事後入力を取り消しました';
  end if;
  if k.requested_by = auth.uid() then raise exception '確認できるのは相手だけです'; end if;
  if k.amount = 0 then   -- 買わなかった
    select * into c from race_decision(r);
    if c.decision <> 'match' then raise exception '%', c.note; end if;
    if exists (select 1 from bets b where b.race_id = r) then raise exception 'すでに記録済みです'; end if;
    insert into bets (race_id, horse_number, status, recorded_by, entered_after, confirmed_by)
    values (r, c.horse_number, 'not_purchased', k.requested_by, true, auth.uid());
    delete from bet_corrections x where x.race_id = r;
    return '「買わなかった」を確認しました';
  end if;
  select * into c from late_bet_check(r, k.amount);
  insert into bets (race_id, horse_number, status, stake_before, planned_amount, actual_amount, fraction,
                    recorded_by, recorded_at, entered_after, confirmed_by)
  values (r, c.horse, 'purchased', c.stake, (c.stake / 100) * 100, k.amount, c.stake % 100,
          k.requested_by, now(), true, auth.uid())
  on conflict (race_id) do update set
    horse_number = excluded.horse_number, status = excluded.status, stake_before = excluded.stake_before,
    planned_amount = excluded.planned_amount, actual_amount = excluded.actual_amount, fraction = excluded.fraction,
    recorded_by = excluded.recorded_by, recorded_at = excluded.recorded_at,
    entered_after = true, confirmed_by = excluded.confirmed_by;
  delete from bet_corrections x where x.race_id = r;
  return '事後入力を確認しました';
end $$;

-- 表示名の変更（自分の分だけ。1〜10文字。相手と同じ名前は不可）
create or replace function public.set_display_name(p_name text)
returns text
language plpgsql security definer set search_path = public as $$
declare
  n text := btrim(coalesce(p_name, ''));
begin
  if not is_player() then raise exception '利用者として登録されていません'; end if;
  if char_length(n) not between 1 and 10 then
    raise exception '表示名は1〜10文字にしてください';
  end if;
  if exists (select 1 from players where display_name = n and user_id <> auth.uid()) then
    raise exception '相手と同じ名前は使えません';
  end if;
  update players set display_name = n, name_set = true where user_id = auth.uid();
  return n;
end $$;

-- 初期資金の変更（100円以上・100円単位。最初の購入を記録する前だけ）
create or replace function public.set_initial_amount(p_amount int)
returns int
language plpgsql security definer set search_path = public as $$
begin
  if not is_player() then raise exception '利用者として登録されていません'; end if;
  if exists (select 1 from bets where status = 'purchased') then
    raise exception '購入の記録があるため、初期資金は変更できません';
  end if;
  if p_amount is null or p_amount < 100 or p_amount > 10000000 or p_amount % 100 <> 0 then
    raise exception '初期資金は100円以上、100円単位で入力してください';
  end if;
  update app_settings set initial_amount = p_amount where id = 1;
  return p_amount;
end $$;

-- 目標金額の変更（1,000円以上・1,000円単位。いつでも）
create or replace function public.set_goal_amount(p_amount int)
returns int
language plpgsql security definer set search_path = public as $$
begin
  if not is_player() then raise exception '利用者として登録されていません'; end if;
  if p_amount is null or p_amount < 1000 or p_amount > 100000000 or p_amount % 1000 <> 0 then
    raise exception '目標金額は1,000円以上、1,000円単位で入力してください';
  end if;
  update app_settings set goal_amount = p_amount where id = 1;
  return p_amount;
end $$;

-- 次の挑戦を始める（ハズレで0円のとき、またはリタイア）。結果待ち・購入の記録待ちがあるときはできない
create or replace function public.start_challenge(p_amount int)
returns int
language plpgsql security definer set search_path = public as $$
declare
  f record;
begin
  if not is_player() then raise exception '利用者として登録されていません'; end if;
  if p_amount is null or p_amount < 100 or p_amount > 10000000 or p_amount % 100 <> 0 then
    raise exception '初期資金は100円以上、100円単位で入力してください';
  end if;
  if exists (select 1 from bet_settlements bs where bs.status = 'purchased' and bs.outcome = 'pending') then
    raise exception '結果待ちのレースがあるため、まだやり直せません';
  end if;
  if exists (select 1 from bet_corrections) then
    raise exception '事後入力の確認待ちのため、まだやり直せません';
  end if;
  if exists (select 1 from races x
              where x.post_time > now() - interval '30 days' and x.post_time <= now() + interval '7 days'
                and not exists (select 1 from bets b where b.race_id = x.id)
                and (select dd.decision from race_decision(x.id) dd) = 'match') then
    raise exception '購入の記録（購入完了／買わなかった）が済んでいないレースがあります';
  end if;
  select * into f from fund_state();
  insert into restarts (initial_amount, reason, ended_amount)
  values (p_amount, case when f.rolling < 100 then 'bust' else 'retire' end, f.rolling);
  return p_amount;
end $$;

-- ---------------------------------------------------------------------
-- 5. 見てよい範囲のルール（RLS：行単位のアクセス制限）
-- ---------------------------------------------------------------------
alter table public.app_settings enable row level security;
alter table public.players      enable row level security;
alter table public.races        enable row level security;
alter table public.horses       enable row level security;
alter table public.picks        enable row level security;
alter table public.bets         enable row level security;
alter table public.results      enable row level security;
alter table public.restarts     enable row level security;

drop policy if exists restarts_read on public.restarts;
create policy restarts_read on public.restarts for select to authenticated using (is_player());

drop policy if exists settings_read on public.app_settings;
create policy settings_read on public.app_settings for select to authenticated using (is_player());

drop policy if exists players_read on public.players;
create policy players_read on public.players for select to authenticated using (is_player());

drop policy if exists races_read on public.races;
create policy races_read on public.races for select to authenticated using (is_player());

drop policy if exists horses_read on public.horses;
create policy horses_read on public.horses for select to authenticated using (is_player());

alter table public.bet_corrections enable row level security;
drop policy if exists corrections_read on public.bet_corrections;
create policy corrections_read on public.bet_corrections for select to authenticated using (is_player());

-- 設定は自分の分だけ
alter table public.user_settings enable row level security;
drop policy if exists user_settings_own on public.user_settings;
create policy user_settings_own on public.user_settings for all to authenticated
  using (is_player() and user_id = auth.uid()) with check (is_player() and user_id = auth.uid());

-- 指名：自分の分はいつでも見える。相手の分は公開後だけ見える。
drop policy if exists picks_read on public.picks;
create policy picks_read on public.picks for select to authenticated
  using (is_player() and (user_id = auth.uid() or is_revealed(race_id)));

drop policy if exists picks_insert on public.picks;
create policy picks_insert on public.picks for insert to authenticated
  with check (is_player() and user_id = auth.uid());

drop policy if exists picks_update on public.picks;
create policy picks_update on public.picks for update to authenticated
  using (user_id = auth.uid() and not is_revealed(race_id))
  with check (user_id = auth.uid());

drop policy if exists bets_read on public.bets;
create policy bets_read on public.bets for select to authenticated using (is_player());

drop policy if exists results_read on public.results;
create policy results_read on public.results for select to authenticated using (is_player());

-- 結果の手入力（自動取得に失敗したときの予備）
drop policy if exists results_manual_insert on public.results;
create policy results_manual_insert on public.results for insert to authenticated
  with check (is_player() and source = 'manual');

drop policy if exists results_manual_update on public.results;
create policy results_manual_update on public.results for update to authenticated
  using (is_player() and source = 'manual')
  with check (is_player() and source = 'manual');

-- ---------------------------------------------------------------------
-- 6. 権限（ログインしていない人は何もできない）
-- ---------------------------------------------------------------------
revoke all on all tables in schema public from anon;
grant select on public.app_settings, public.players, public.races, public.horses,
                public.picks, public.bets, public.results, public.bet_settlements, public.restarts to authenticated;
grant insert, update on public.picks, public.results to authenticated;
revoke all on public.bet_corrections, public.user_settings from authenticated;
grant select on public.bet_corrections to authenticated;
grant select, insert, update on public.user_settings to authenticated;
grant all on all tables in schema public to service_role;

revoke execute on all functions in schema public from anon, public;
grant execute on function
  public.is_player(), public.is_revealed(text), public.submission_status(),
  public.race_decision(text), public.all_decisions(), public.fund_state(),
  public.purchase_preview(text), public.confirm_purchase(text, int),
  public.mark_not_purchased(text), public.undo_bet(text),
  public.set_display_name(text), public.set_initial_amount(int),
  public.set_goal_amount(int), public.start_challenge(int),
  public.request_late_bet(text, int), public.resolve_late_bet(text, boolean)
  to authenticated;
notify pgrst, 'reload schema';
