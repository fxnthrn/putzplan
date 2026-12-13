import { CONFIG } from './config.js';
import { SEED_ROOMS, seedTasks } from './seed.js';

export const DEMO = !CONFIG.SUPABASE_URL;

// ------------------------------------------------------------
// Supabase
// ------------------------------------------------------------
function supabaseApi() {
  let sb, me;
  const must = ({ data, error }) => { if (error) throw error; return data; };

  return {
    demo: false,
    async init() {
      const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
      sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true },
      });
      const { data } = await sb.auth.getSession();
      return data.session ? data.session.user.id : null;
    },
    async signIn(email, password) {
      must(await sb.auth.signInWithPassword({ email, password }));
    },
    async signUp(email, password) {
      const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
      if (error) throw error;
      return !!data.session; // true = sofort eingeloggt (keine Bestätigung nötig)
    },
    async signOut() { await sb.auth.signOut(); },
    async loadAll() {
      // Supabase liefert max. 1000 Zeilen pro Abfrage → seitenweise laden
      const all = async (make) => {
        const out = [];
        for (let from = 0; ; from += 1000) {
          const page = must(await make().range(from, from + 999));
          out.push(...page);
          if (page.length < 1000) return out;
        }
      };
      const since = addDays(new Date(), -200).toISOString();
      const [members, rooms, tasks, sessions, recent, plans] = await Promise.all([
        all(() => sb.from('members').select('*').order('created_at')),
        all(() => sb.from('rooms').select('*').order('sort')),
        all(() => sb.from('tasks').select('*').order('sort')),
        all(() => sb.from('sessions').select('*').order('done_at', { ascending: false })),
        // erledigte To-dos nur der letzten ~200 Tage (reicht für "fällig"-Berechnung)
        all(() => sb.from('session_tasks').select('session_id, task_id, sessions!inner(done_at)').gte('sessions.done_at', since).order('session_id').order('task_id')),
        all(() => sb.from('plans').select('*').gte('day', isoDay(addDays(new Date(), -14))).order('day')),
      ]);
      const sessionTasks = recent.map(({ session_id, task_id }) => ({ session_id, task_id }));
      const { data } = await sb.auth.getUser();
      me = data.user.id;
      return { me, members, rooms, tasks, sessions, sessionTasks, plans };
    },
    async saveSession(s, taskIds) {
      const row = must(await sb.from('sessions').insert(s).select().single());
      if (taskIds.length) must(await sb.from('session_tasks').insert(taskIds.map((task_id) => ({ session_id: row.id, task_id }))));
      return row;
    },
    async deleteSession(id) { must(await sb.from('sessions').delete().eq('id', id)); },
    async setPlan(member_id, day, room_ids) {
      if (!room_ids.length) must(await sb.from('plans').delete().eq('member_id', member_id).eq('day', day));
      else must(await sb.from('plans').upsert({ member_id, day, room_ids }, { onConflict: 'member_id,day' }));
    },
    async upsertTask(t) {
      const { id, ...rest } = t;
      if (id) return must(await sb.from('tasks').update(rest).eq('id', id).select().single());
      return must(await sb.from('tasks').insert(rest).select().single());
    },
    async updateMember(id, patch) { must(await sb.from('members').update(patch).eq('id', id)); },
    async savePushSub(sub) {
      const j = sub.toJSON();
      must(await sb.from('push_subscriptions').upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, member_id: me }));
    },
    async deletePushSub(endpoint) { must(await sb.from('push_subscriptions').delete().eq('endpoint', endpoint)); },
    async testPush() {
      const { data, error } = await sb.functions.invoke('push', { body: { test: true } });
      if (error) throw error;
      return data;
    },
  };
}

// ------------------------------------------------------------
// Demo (nur im Browser, mit erfundener Beispiel-Historie)
// ------------------------------------------------------------
function demoApi() {
  const KEY = 'putzplan-demo-v2';
  let db;
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {} };

  function makeDemo() {
    const members = [
      { id: 'me', name: 'Du', color: '#257de0' },
      { id: 'lilly', name: 'Lilly', color: '#f47230' },
    ];
    const rooms = SEED_ROOMS.map((r, i) => ({ id: r.id, name: r.name, icon: r.icon, sort: i }));
    const tasks = seedTasks();
    const sessions = [], sessionTasks = [];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const lastDone = {};
    for (let d = 120; d >= 1; d--) {
      for (const r of rooms) {
        if (rnd() > 0.2) continue; // ~ alle 5 Tage pro Raum
        const who = rnd() < 0.56 ? 'me' : 'lilly';
        const at = addDays(new Date(), -d); at.setHours(10 + Math.floor(rnd() * 9), 0, 0, 0);
        const rt = tasks.filter((t) => t.room_id === r.id);
        const due = rt.filter((t) => isDue(t, lastDone[t.id], at));
        const skill = who === 'me' ? 0.78 : 0.88;
        const done = due.filter(() => rnd() < skill);
        const extras = rt.filter((t) => !due.includes(t) && rnd() < 0.05);
        const id = 's' + sessions.length;
        [...done, ...extras].forEach((t) => { sessionTasks.push({ session_id: id, task_id: t.id }); lastDone[t.id] = at.toISOString(); });
        sessions.push({ id, room_id: r.id, member_id: who, done_at: at.toISOString(), due_count: due.length, due_done: done.length, extra_done: extras.length, note: null });
      }
    }
    sessions.reverse();
    const plans = [];
    return { members, rooms, tasks, sessions, sessionTasks, plans };
  }

  return {
    demo: true,
    async init() {
      try { db = JSON.parse(localStorage.getItem(KEY)); } catch {}
      if (!db) { db = makeDemo(); persist(); }
      return 'me';
    },
    async signIn() {}, async signUp() { return true; }, async signOut() { try { localStorage.removeItem(KEY); } catch {} db = makeDemo(); },
    async loadAll() { return { me: 'me', ...structuredClone(db) }; },
    async saveSession(s, taskIds) {
      const row = { id: 's' + Date.now(), ...s };
      db.sessions.unshift(row);
      taskIds.forEach((task_id) => db.sessionTasks.push({ session_id: row.id, task_id }));
      persist(); return row;
    },
    async deleteSession(id) {
      db.sessions = db.sessions.filter((s) => s.id !== id);
      db.sessionTasks = db.sessionTasks.filter((x) => x.session_id !== id); persist();
    },
    async setPlan(member_id, day, room_ids) {
      db.plans = db.plans.filter((p) => !(p.member_id === member_id && p.day === day));
      if (room_ids.length) db.plans.push({ id: member_id + day, member_id, day, room_ids });
      persist();
    },
    async upsertTask(t) {
      let row;
      if (t.id) row = Object.assign(db.tasks.find((x) => x.id === t.id), t);
      else db.tasks.push((row = { ...t, id: Math.max(0, ...db.tasks.map((x) => x.id)) + 1 }));
      persist(); return row;
    },
    async updateMember(id, patch) { Object.assign(db.members.find((m) => m.id === id), patch); persist(); },
    async savePushSub() {}, async deletePushSub() {},
    async testPush() { throw new Error('Im Demo-Modus gibt es keine Push-Benachrichtigungen.'); },
  };
}

export const api = DEMO ? demoApi() : supabaseApi();

// ------------------------------------------------------------
// Helfer (auch von app.js genutzt)
// ------------------------------------------------------------
export function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
export function isoDay(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}
/** Ist ein To-do fällig? Immer, wenn kein Intervall; sonst wenn zuletzt vor ≥ Intervall Tagen erledigt. */
export function isDue(task, lastDoneIso, now = new Date()) {
  if (!task.interval_days) return true;
  if (!lastDoneIso) return true;
  return (now - new Date(lastDoneIso)) / 86400000 >= task.interval_days - 0.5;
}
