-- ============================================================
-- Putzplan – stündlicher Aufruf der Push-Funktion
-- Erst ausführen, NACHDEM die Edge Function "push" angelegt ist.
-- DEIN-PROJEKT ersetzen.
-- ============================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('putzplan-push') where exists (select 1 from cron.job where jobname = 'putzplan-push');

select cron.schedule('putzplan-push', '0 * * * *', $$
  select net.http_post(
    url := 'https://DEIN-PROJEKT.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select value from public.app_secrets where key = 'cron_secret')),
    body := '{}'::jsonb
  );
$$);
