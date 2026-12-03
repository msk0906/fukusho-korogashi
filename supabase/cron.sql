-- =====================================================================
-- 15分ごとの自動取得（Supabaseの定時実行）
-- 使い方：Edge Function「sync」を登録したあと、SQL Editor にすべて貼り付けて「Run」。
--         何度実行しても壊れません。
-- =====================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 取得の状態と、定時実行の合言葉（画面からは読めない。合言葉は自動で作られる）
create table if not exists public.sync_state (
  id          int primary key default 1 check (id = 1),
  cron_key    uuid not null default gen_random_uuid(),
  running     boolean not null default false,
  started_at  timestamptz,
  finished_at timestamptz,
  last_error  text
);
insert into public.sync_state (id) values (1) on conflict do nothing;
alter table public.sync_state enable row level security;
revoke all on public.sync_state from anon, authenticated;
grant all on public.sync_state to service_role;

-- 毎日 7:00〜21:45 の15分ごと（時刻は世界標準時。日本時間 = UTC + 9時間）
select cron.schedule('jra-sync', '*/15 22,23,0-12 * * *', $$
  select net.http_post(
    url     := 'https://mvvpshwikkdlirrqojcn.supabase.co/functions/v1/sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', s.cron_key::text),
    body    := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) from public.sync_state s where s.id = 1;
$$);

notify pgrst, 'reload schema';
