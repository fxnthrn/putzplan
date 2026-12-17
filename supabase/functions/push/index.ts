// Supabase Edge Function "push"
// - Wird stündlich per pg_cron aufgerufen (Header x-cron-secret).
//   Sonntag 18 Uhr (Berlin): Planungsfrage an alle, die nächste Woche noch nichts geplant haben.
//   Täglich 9 Uhr (Berlin): Erinnerung an alle, die für heute etwas geplant haben.
// - Läuft alle 5 Minuten: Erinnerungen aus „Mein Planer“ (pünktlich / 30 / 60 Minuten vorher).
// - Aus der App mit { test: true } aufrufbar → Test-Benachrichtigung an den eingeloggten User.
//
// Schlüssel (VAPID, Cron-Secret) liegen in der Tabelle public.app_secrets (RLS ohne Policies →
// nur mit Service-Role lesbar). "Verify JWT" ist aus, die Funktion prüft selbst.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const APP = 'https://fxnthrn.github.io/schlieplich/';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
let secrets: Record<string, string> | null = null;
async function loadSecrets() {
  if (secrets) return secrets;
  const { data, error } = await db.from('app_secrets').select('key, value');
  if (error) throw error;
  secrets = Object.fromEntries((data ?? []).map((r) => [r.key, r.value]));
  webpush.setVapidDetails(secrets.vapid_subject ?? 'mailto:putzplan@example.com', secrets.vapid_public, secrets.vapid_private);
  return secrets;
}

type Msg = { title: string; body: string; url?: string; tag?: string };

async function sendTo(memberId: string, msg: Msg) {
  const { data: subs } = await db.from('push_subscriptions').select('*').eq('member_id', memberId);
  let sent = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 60 * 60 * 6 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
      else console.error('push error', code, e);
    }
  }
  return sent;
}

// Datum/Uhrzeit in Berlin
function berlinNow() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' })
      .formatToParts(new Date()).map((p) => [p.type, p.value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) % 24, minute: Number(parts.minute), weekday: parts.weekday as string };
}
function addDays(iso: string, n: number) {
  const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  const body = await req.json().catch(() => ({}));
  const sec = await loadSecrets();

  // --- Test aus der App ---
  if (body.test) {
    const token = req.headers.get('Authorization')?.replace('Bearer ', '');
    const { data } = await db.auth.getUser(token);
    if (!data.user) return json({ error: 'not logged in' }, 401);
    const sent = await sendTo(data.user.id, { title: 'Schlieplich', body: 'Benachrichtigungen funktionieren! 🧽', url: APP + '#home', tag: 'test' });
    return json({ sent });
  }

  // --- Cron ---
  if (!sec.cron_secret || req.headers.get('x-cron-secret') !== sec.cron_secret) return json({ error: 'forbidden' }, 403);
  const now = berlinNow();
  const force = body.force as string | undefined; // zum Testen: "sunday" oder "daily"
  const { data: members } = await db.from('members').select('id, name');
  const rooms = Object.fromEntries(((await db.from('rooms').select('id, name')).data ?? []).map((r) => [r.id, r.name]));
  const log: string[] = [];

  const topOfHour = now.minute < 5; // Cron läuft alle 5 Minuten
  if ((now.weekday === 'Sun' && now.hour === 18 && topOfHour) || force === 'sunday') {
    const mon = addDays(now.day, 1), sun = addDays(now.day, 7);
    const { data: plans } = await db.from('plans').select('member_id').gte('day', mon).lte('day', sun);
    const planned = new Set((plans ?? []).map((p) => p.member_id));
    for (const m of members ?? []) {
      if (planned.has(m.id)) continue;
      const n = await sendTo(m.id, { title: 'Neue Woche, neues Schrubben 🗓️', body: `Hey ${m.name}, wann willst du diese Woche putzen? Tippe zum Planen.`, url: APP + '#clean/plan', tag: 'plan' });
      log.push(`sunday→${m.name}:${n}`);
    }
  }

  if ((now.hour === 9 && topOfHour) || force === 'daily') {
    const { data: plans } = await db.from('plans').select('member_id, room_ids').eq('day', now.day);
    for (const p of plans ?? []) {
      if (!p.room_ids?.length) continue;
      const names = p.room_ids.map((id: number) => rooms[id]).filter(Boolean).join(', ');
      const n = await sendTo(p.member_id, { title: 'Heute ist Putztag 🧽', body: `Geplant: ${names}`, url: APP + '#clean', tag: 'today' });
      log.push(`daily→${p.member_id}:${n}`);
    }
  }

  // --- Erinnerungen aus „Mein Planer“ ---
  const nowMin = now.hour * 60 + now.minute;
  const { data: due } = await db.from('planner_items').select('id, owner, title, time, remind_min')
    .eq('day', now.day).eq('done', false).is('reminded_at', null).not('remind_min', 'is', null).not('time', 'is', null);
  for (const it of due ?? []) {
    const [h, m] = String(it.time).split(':').map(Number);
    const fire = h * 60 + m - it.remind_min;
    if (fire > nowMin || fire < nowMin - 60) continue; // noch nicht dran oder zu alt
    const when = it.remind_min ? `in ${it.remind_min === 60 ? '1 Stunde' : it.remind_min + ' Minuten'}` : 'jetzt';
    const n = await sendTo(it.owner, { title: it.title, body: `${String(it.time).slice(0, 5)} Uhr · ${when}`, url: APP + '#plan', tag: 'pi-' + it.id });
    await db.from('planner_items').update({ reminded_at: new Date().toISOString() }).eq('id', it.id);
    log.push(`remind→${it.id}:${n}`);
  }

  return json({ now, log });
});
