import { api, DEMO, addDays, isoDay, isDue } from './api.js';
import { CONFIG } from './config.js';

// ------------------------------------------------------------
// Zustand & Helfer
// ------------------------------------------------------------
const S = { d: null, range: '3m', shareBy: 'sessions', planWeek: null, clean: null, editRoom: null };
const app = document.getElementById('app');
const tabs = document.getElementById('tabs');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 86400000;
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const dark = () => matchMedia('(prefers-color-scheme: dark)').matches;
const DARK_STEP = { '#257de0': '#338ced', '#f47230': '#e76624' };
const colorOf = (m) => (dark() ? DARK_STEP[m?.color] || m?.color : m?.color) || '#888';
const pct = (x) => (x == null || isNaN(x) ? '–' : Math.round(x * 100) + ' %');
const fmtDate = (d) => new Date(d).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
const thor = (s) => (s.due_count ? s.due_done / s.due_count : 1);
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

function ago(iso) {
  if (!iso) return 'noch nie';
  const days = Math.floor((startOfDay(new Date()) - startOfDay(new Date(iso))) / DAY);
  if (days <= 0) return 'heute';
  if (days === 1) return 'gestern';
  return `vor ${days} Tagen`;
}
function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function monday(d) { const x = startOfDay(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}
async function guard(fn) {
  try { return await fn(); } catch (e) { console.error(e); toast('Fehler: ' + (e.message || e)); }
}

// abgeleitete Daten
function derive(d) {
  d.byMember = Object.fromEntries(d.members.map((m) => [m.id, m]));
  d.byRoom = Object.fromEntries(d.rooms.map((r) => [r.id, r]));
  d.meM = d.byMember[d.me];
  d.other = d.members.find((m) => m.id !== d.me);
  d.tasksOf = (roomId) => d.tasks.filter((t) => t.room_id === roomId && !t.archived).sort((a, b) => a.sort - b.sort || a.id - b.id);
  const sessAt = Object.fromEntries(d.sessions.map((s) => [s.id, s.done_at]));
  d.lastDone = {};
  for (const st of d.sessionTasks) {
    const at = sessAt[st.session_id];
    if (at && (!d.lastDone[st.task_id] || at > d.lastDone[st.task_id])) d.lastDone[st.task_id] = at;
  }
  d.lastSession = {};
  for (const s of d.sessions) if (!d.lastSession[s.room_id] || s.done_at > d.lastSession[s.room_id].done_at) d.lastSession[s.room_id] = s;
  return d;
}
async function refresh() { S.d = derive(await api.loadAll()); }

// ------------------------------------------------------------
// Start & Routing
// ------------------------------------------------------------
async function boot() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  const uid = await guard(() => api.init());
  if (!uid) return renderLogin();
  await guard(refresh);
  if (!S.d) { app.innerHTML = '<p class="muted">Daten konnten nicht geladen werden. <button class="secondary" onclick="location.reload()">Neu laden</button></p>'; return; }
  if (!S.d.meM) { app.innerHTML = '<div class="card"><h2>Kein Zugriff</h2><p class="muted">Dein Account ist nicht als Mitglied eingetragen. Hast du das SQL-Skript ausgeführt?</p><button id="lo">Abmelden</button></div>'; document.getElementById('lo').onclick = async () => { await api.signOut(); location.reload(); }; return; }
  tabs.hidden = false;
  addEventListener('hashchange', route);
  route();
}

function route() {
  const [view, arg] = (location.hash.slice(1) || 'home').split('/');
  for (const a of tabs.querySelectorAll('a')) a.classList.toggle('active', a.dataset.tab === (view === 'clean' ? 'home' : view));
  if (view !== 'clean') S.clean = null;
  const fn = { home: renderHome, clean: () => renderClean(+arg), plan: renderPlan, stats: renderStats, settings: renderSettings }[view] || renderHome;
  fn();
  if (!route.keep) scrollTo(0, 0);
  route.keep = false;
}
const rerender = () => { route.keep = true; route(); };

// ------------------------------------------------------------
// Login
// ------------------------------------------------------------
function renderLogin(mode = 'in') {
  tabs.hidden = true;
  const up = mode === 'up';
  app.innerHTML = `
    <h1>Schönes Schrubben 🧽</h1>
    <p class="muted">${up ? 'Lege dein Konto an. Das Passwort wählst du selbst.' : 'Melde dich mit deinem Account an.'}</p>
    <form id="login" class="card">
      <label for="em">E-Mail</label><input id="em" type="email" autocomplete="username" required>
      <label for="pw">Passwort${up ? ' (mind. 6 Zeichen)' : ''}</label><input id="pw" type="password" minlength="6" autocomplete="${up ? 'new-password' : 'current-password'}" required>
      <button class="block" style="margin-top:16px">${up ? 'Konto erstellen' : 'Anmelden'}</button>
    </form>
    <button class="ghost block" id="switch">${up ? 'Ich habe schon ein Konto' : 'Noch kein Konto? Konto erstellen'}</button>`;
  document.getElementById('switch').onclick = () => renderLogin(up ? 'in' : 'up');
  document.getElementById('login').onsubmit = async (e) => {
    e.preventDefault();
    const email = e.target.em.value.trim(), pw = e.target.pw.value;
    if (!up) {
      const ok = await guard(async () => { await api.signIn(email, pw); return true; });
      if (ok) location.reload();
      return;
    }
    const res = await guard(() => api.signUp(email, pw));
    if (res === true) return location.reload();
    // Eingeladene Konten sind sofort bestätigt → direkt anmelden
    if (res === false) { try { await api.signIn(email, pw); return location.reload(); } catch {} }
    if (res === false) app.innerHTML = `<h1>Fast geschafft ✉️</h1><div class="card"><p style="margin-top:0">Dein Konto für <b>${esc(email)}</b> ist angelegt. Es muss noch freigeschaltet werden – entweder über den Link in der Bestätigungs-Mail oder durch Claude.</p><button class="block" onclick="location.reload()">Zur Anmeldung</button></div>`;
  };
}

// ------------------------------------------------------------
// Übersicht
// ------------------------------------------------------------
function weekPlans(mon) {
  const days = [...Array(7)].map((_, i) => isoDay(addDays(mon, i)));
  return S.d.plans.filter((p) => days.includes(p.day)).sort((a, b) => a.day.localeCompare(b.day));
}

function renderHome() {
  const d = S.d;
  const today = isoDay(new Date());
  const plans = weekPlans(monday(new Date())).filter((p) => p.day >= today);
  const isSunday = new Date().getDay() === 0;
  const myNext = weekPlans(addDays(monday(new Date()), 7)).some((p) => p.member_id === d.me);

  app.innerHTML = `
    ${DEMO ? '<div class="banner">Demo-Modus: Die Beispieldaten sind erfunden und werden nur auf diesem Gerät gespeichert.</div>' : ''}
    <h1>Hallo ${esc(d.meM.name)} 👋</h1>
    <p class="muted" style="margin-top:0">Welchen Raum nimmst du dir vor?</p>
    ${isSunday && !myNext ? `<a class="card" href="#plan" style="border-color:var(--accent)"><b>🗓️ Es ist Sonntag!</b><div class="muted small">Wann putzt du nächste Woche? Tippe zum Planen.</div></a>` : ''}
    ${d.rooms.map((r) => roomCard(r)).join('')}
    <h2>Diese Woche geplant</h2>
    <div class="card">
      ${plans.length ? plans.map((p) => `
        <div class="row" style="padding:5px 0">
          <span class="dot" style="background:${colorOf(d.byMember[p.member_id])}"></span>
          <span style="width:64px">${p.day === today ? '<b>Heute</b>' : WD[new Date(p.day + 'T12:00').getDay()] + ' ' + fmtDate(p.day + 'T12:00')}</span>
          <span class="grow">${esc(d.byMember[p.member_id]?.name)}: ${p.room_ids.map((id) => esc(d.byRoom[id]?.name)).join(', ')}</span>
        </div>`).join('') : '<p class="muted small" style="margin:0">Noch nichts geplant.</p>'}
      <a href="#plan" class="btn secondary" style="margin-top:10px;width:100%">Woche planen</a>
    </div>`;
}

function roomCard(r) {
  const d = S.d;
  const last = d.lastSession[r.id];
  const tasks = d.tasksOf(r.id);
  const due = tasks.filter((t) => isDue(t, d.lastDone[t.id]));
  const extraDue = due.filter((t) => t.interval_days).length;
  const days = last ? Math.floor((Date.now() - new Date(last.done_at)) / DAY) : null;
  return `
    <a class="card room" href="#clean/${r.id}">
      <div class="icon" aria-hidden="true">${esc(r.icon)}</div>
      <div class="grow">
        <div class="name">${esc(r.name)}</div>
        <div class="meta ${days == null || days >= 10 ? 'overdue' : ''}">
          ${last ? `${ago(last.done_at)} · ${esc(d.byMember[last.member_id]?.name)} · ${pct(thor(last))}` : 'noch nie geputzt'}
        </div>
        <div class="meta">${due.length} To-dos${extraDue ? ` · <span class="overdue">${extraDue} Extra fällig</span>` : ''}</div>
      </div>
      <div class="chev" aria-hidden="true">›</div>
    </a>`;
}

// ------------------------------------------------------------
// Putzen (Checkliste)
// ------------------------------------------------------------
function renderClean(roomId) {
  const d = S.d;
  const room = d.byRoom[roomId];
  if (!room) return renderHome();
  if (!S.clean || S.clean.roomId !== roomId) S.clean = { roomId, checked: new Set(), who: d.me, date: isoDay(new Date()), note: '' };
  const c = S.clean;
  const tasks = d.tasksOf(roomId);
  const due = tasks.filter((t) => isDue(t, d.lastDone[t.id]));
  const extra = tasks.filter((t) => !due.includes(t));
  const doneDue = due.filter((t) => c.checked.has(t.id)).length;
  const sections = [...new Set(due.map((t) => t.section || ''))];

  const row = (t, isExtra) => `
    <div class="task ${c.checked.has(t.id) ? 'done' : ''}" data-id="${t.id}" role="checkbox" aria-checked="${c.checked.has(t.id)}" tabindex="0">
      <div class="box">${c.checked.has(t.id) ? '✓' : ''}</div>
      <div class="t">${esc(t.title)}${t.interval_days ? ` <span class="tag ${isExtra ? '' : 'warn'}">${t.interval_days >= 60 ? 'selten' : 'gelegentlich'}${isExtra ? ' · ' + ago(d.lastDone[t.id]) : ' · fällig'}</span>` : ''}</div>
    </div>`;

  app.innerHTML = `
    <div class="topbar"><a class="back" href="#home">‹ Zurück</a></div>
    <div class="row spread">
      <h1>${esc(room.icon)} ${esc(room.name)}</h1>
      <button class="ghost" id="all">${doneDue === due.length && due.length ? 'Keine' : 'Alle'} abhaken</button>
    </div>
    <div class="progress" aria-hidden="true"><div style="width:${due.length ? (doneDue / due.length) * 100 : 100}%"></div></div>
    <div class="muted small">${doneDue} von ${due.length} erledigt · Gründlichkeit ${pct(due.length ? doneDue / due.length : 1)}</div>
    ${sections.map((sec) => `
      ${sec ? `<h3>${esc(sec)}</h3>` : '<div style="height:12px"></div>'}
      <div class="card" style="padding:0 14px">${due.filter((t) => (t.section || '') === sec).map((t) => row(t, false)).join('')}</div>
    `).join('')}
    <form id="addf" class="card row" style="padding:8px 8px 8px 14px;margin-top:12px">
      <input id="addt" placeholder="Neues To-do …" maxlength="120" style="border:0;padding:8px 0;background:transparent" aria-label="Neues To-do">
      <button class="secondary" style="padding:9px 14px;white-space:nowrap">+ Hinzufügen</button>
    </form>
    <div class="muted small" style="margin:-4px 2px 0">Wird abgehakt und für alle künftigen Putzrunden in ${esc(room.name)} gespeichert.</div>
    ${extra.length ? `
      <details ${extra.some((t) => c.checked.has(t.id)) ? 'open' : ''}>
        <summary>Gerade nicht fällig (${extra.length}) – zählt als Bonus</summary>
        <div class="card" style="padding:0 14px">${extra.map((t) => row(t, true)).join('')}</div>
      </details>` : ''}
    <div class="savebar">
      <div class="row">
        <div class="seg grow" role="group" aria-label="Wer hat geputzt?">
          ${d.members.map((m) => `<button data-who="${m.id}" aria-pressed="${c.who === m.id}"><span class="dot" style="background:${colorOf(m)}"></span> ${esc(m.name)}</button>`).join('')}
        </div>
        <input type="date" id="date" value="${c.date}" max="${isoDay(new Date())}" aria-label="Datum">
      </div>
      <div class="row"><button class="block" id="save" ${c.checked.size ? '' : 'disabled'}>Fertig – speichern</button></div>
    </div>`;

  app.querySelectorAll('.task').forEach((el) => {
    const toggle = () => { const id = +el.dataset.id; c.checked.has(id) ? c.checked.delete(id) : c.checked.add(id); rerender(); };
    el.onclick = toggle;
    el.onkeydown = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); } };
  });
  document.getElementById('all').onclick = () => {
    const allDone = due.every((t) => c.checked.has(t.id));
    due.forEach((t) => (allDone ? c.checked.delete(t.id) : c.checked.add(t.id)));
    rerender();
  };
  document.getElementById('addf').onsubmit = async (e) => {
    e.preventDefault();
    const title = document.getElementById('addt').value.trim();
    if (!title) return;
    const sort = Math.max(-1, ...tasks.map((t) => t.sort)) + 1;
    await guard(async () => {
      const row = await api.upsertTask({ room_id: roomId, section: null, title, interval_days: null, sort, archived: false });
      if (row?.id) c.checked.add(row.id);
      await refresh(); rerender(); toast('To-do hinzugefügt ✓');
    });
  };
  app.querySelectorAll('[data-who]').forEach((b) => (b.onclick = () => { c.who = b.dataset.who; rerender(); }));
  document.getElementById('date').onchange = (e) => { c.date = e.target.value || isoDay(new Date()); };
  document.getElementById('save').onclick = async (e) => {
    e.target.disabled = true;
    const at = c.date === isoDay(new Date()) ? new Date() : new Date(c.date + 'T12:00');
    const ok = await guard(async () => {
      await api.saveSession({
        room_id: roomId, member_id: c.who, done_at: at.toISOString(),
        due_count: due.length, due_done: doneDue,
        extra_done: extra.filter((t) => c.checked.has(t.id)).length,
      }, [...c.checked]);
      await refresh();
      return true;
    });
    if (ok) {
      const p = due.length ? doneDue / due.length : 1;
      toast(p >= 1 ? `Perfekt! ${room.name} glänzt ✨` : `${room.name} gespeichert – ${pct(p)} gründlich`);
      S.clean = null; location.hash = '#home';
    } else e.target.disabled = false;
  };
}

// ------------------------------------------------------------
// Planen
// ------------------------------------------------------------
function renderPlan() {
  const d = S.d;
  const thisMon = monday(new Date());
  if (S.planWeek == null) S.planWeek = new Date().getDay() === 0 ? 1 : 0;
  const mon = addDays(thisMon, S.planWeek * 7);
  const today = isoDay(new Date());
  const myColor = colorOf(d.meM);

  const days = [...Array(7)].map((_, i) => addDays(mon, i)).filter((dt) => isoDay(dt) >= today).map((date) => {
    const iso = isoDay(date);
    const mine = d.plans.find((p) => p.member_id === d.me && p.day === iso);
    const others = d.plans.filter((p) => p.member_id !== d.me && p.day === iso);
    const past = iso < today;
    return `
      <div class="card day ${past ? 'past' : ''} ${iso === today ? 'today' : ''}">
        <div class="row spread">
          <span class="dname">${WD[date.getDay()]}, ${date.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })}</span>
          ${iso === today ? '<span class="tag">Heute</span>' : ''}
        </div>
        <div class="chips" style="--me:${myColor}">
          ${d.rooms.map((r) => `<button class="chip" data-day="${iso}" data-room="${r.id}" aria-pressed="${!!mine?.room_ids.includes(r.id)}" ${past ? 'disabled' : ''}>${esc(r.icon)} ${esc(r.name)}</button>`).join('')}
        </div>
        ${others.map((p) => `<div class="other-plan"><span class="dot" style="background:${colorOf(d.byMember[p.member_id])}"></span>${esc(d.byMember[p.member_id]?.name)}: ${p.room_ids.map((id) => esc(d.byRoom[id]?.name)).join(', ')}</div>`).join('')}
      </div>`;
  }).join('');

  app.innerHTML = `
    <h1>Woche planen</h1>
    <p class="muted" style="margin-top:0">Tippe die Räume an, die du an einem Tag putzen willst. ${d.other ? esc(d.other.name) + 's Plan siehst du darunter.' : ''}</p>
    <div class="seg" role="group" aria-label="Woche" style="margin-bottom:14px">
      <button data-w="0" aria-pressed="${S.planWeek === 0}">Diese Woche</button>
      <button data-w="1" aria-pressed="${S.planWeek === 1}">Nächste Woche</button>
    </div>
    ${days}`;

  app.querySelectorAll('[data-w]').forEach((b) => (b.onclick = () => { S.planWeek = +b.dataset.w; rerender(); }));
  app.querySelectorAll('.chip[data-room]').forEach((b) => (b.onclick = async () => {
    const day = b.dataset.day, room = +b.dataset.room;
    let p = d.plans.find((x) => x.member_id === d.me && x.day === day);
    const ids = new Set(p?.room_ids || []);
    ids.has(room) ? ids.delete(room) : ids.add(room);
    const room_ids = [...ids].sort();
    // optimistisch aktualisieren
    if (p) p.room_ids = room_ids; else d.plans.push((p = { member_id: d.me, day, room_ids }));
    if (!room_ids.length) d.plans = d.plans.filter((x) => x !== p);
    rerender();
    await guard(() => api.setPlan(d.me, day, room_ids));
  }));
}

// ------------------------------------------------------------
// Statistik
// ------------------------------------------------------------
let chartLib;
function loadChart() {
  if (window.Chart) return Promise.resolve(window.Chart);
  return (chartLib ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.js';
    s.onload = () => res(window.Chart); s.onerror = rej;
    document.head.appendChild(s);
  }));
}
const charts = [];

function bucketsFor(range, from) {
  // Woche für ≤ 3 Monate, sonst Monat
  const monthly = range === '12m' || range === 'all';
  const out = [];
  let cur = monthly ? new Date(from.getFullYear(), from.getMonth(), 1) : monday(from);
  const end = new Date();
  while (cur <= end) {
    const next = monthly ? new Date(cur.getFullYear(), cur.getMonth() + 1, 1) : addDays(cur, 7);
    out.push({ from: cur, to: next, label: monthly ? cur.toLocaleDateString('de-DE', { month: 'short', year: '2-digit' }) : 'KW ' + isoWeek(cur) });
    cur = next;
  }
  return { monthly, buckets: out };
}
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / DAY + 1) / 7);
}

function renderStats() {
  const d = S.d;
  const ranges = { '4w': ['4 Wo.', 28], '3m': ['3 Mon.', 91], '12m': ['12 Mon.', 365], all: ['Alles', null] };
  const oldest = d.sessions.length ? new Date(d.sessions[d.sessions.length - 1].done_at) : new Date();
  const from = ranges[S.range][1] ? startOfDay(addDays(new Date(), -ranges[S.range][1] + 1)) : startOfDay(oldest);
  const ses = d.sessions.filter((s) => new Date(s.done_at) >= from);
  const M = d.members;
  const per = Object.fromEntries(M.map((m) => {
    const mine = ses.filter((s) => s.member_id === m.id);
    return [m.id, {
      n: mine.length,
      tasks: mine.reduce((a, s) => a + s.due_done + s.extra_done, 0),
      thor: avg(mine.map(thor)),
      perfect: mine.filter((s) => thor(s) >= 1).length,
      extra: mine.reduce((a, s) => a + s.extra_done, 0),
    }];
  }));
  const key = S.shareBy === 'sessions' ? 'n' : 'tasks';
  const total = M.reduce((a, m) => a + per[m.id][key], 0);

  app.innerHTML = `
    <h1>Statistik</h1>
    <div class="seg" role="group" aria-label="Zeitraum" style="margin:8px 0 14px">
      ${Object.entries(ranges).map(([k, [l]]) => `<button data-r="${k}" aria-pressed="${S.range === k}">${l}</button>`).join('')}
    </div>
    ${!ses.length ? '<div class="card muted">In diesem Zeitraum wurde noch nichts geputzt.</div>' : `
    <div class="card">
      <div class="row spread"><b>Wer putzt wie viel?</b>
        <div class="seg" role="group" aria-label="Zählen nach" style="width:150px">
          <button data-share="sessions" aria-pressed="${S.shareBy === 'sessions'}">Räume</button>
          <button data-share="tasks" aria-pressed="${S.shareBy === 'tasks'}">To-dos</button>
        </div>
      </div>
      <div class="split" role="img" aria-label="${M.map((m) => `${esc(m.name)} ${total ? Math.round((per[m.id][key] / total) * 100) : 0} Prozent`).join(', ')}">
        ${M.map((m) => `<div style="width:${total ? (per[m.id][key] / total) * 100 : 0}%;background:${colorOf(m)}"></div>`).join('')}
      </div>
      <div class="row spread">
        ${M.map((m) => `<div><div class="row" style="gap:6px"><span class="dot" style="background:${colorOf(m)}"></span><b>${esc(m.name)}</b></div>
          <div style="font-size:26px;font-weight:700;font-variant-numeric:tabular-nums">${total ? Math.round((per[m.id][key] / total) * 100) : 0} %</div>
          <div class="muted small">${per[m.id][key]} ${key === 'n' ? 'Räume' : 'To-dos'}</div></div>`).join('')}
      </div>
    </div>
    <div class="tiles">
      ${M.map((m) => `<div class="card tile">
        <div class="label row" style="gap:6px"><span class="dot" style="background:${colorOf(m)}"></span>Gründlichkeit ${esc(m.name)}</div>
        <div class="val">${pct(per[m.id].thor)}</div>
        <div class="muted small">${per[m.id].perfect}× alles erledigt${per[m.id].extra ? ` · ${per[m.id].extra} Extras` : ''}</div>
      </div>`).join('')}
    </div>
    <h2>Geputzte Räume im Verlauf</h2>
    <div class="card">${legend(M)}<div class="chart-box"><canvas id="c1" aria-label="Geputzte Räume pro Zeitraum"></canvas></div>${tableToggle('t1')}</div>
    <h2>Gründlichkeit im Verlauf</h2>
    <div class="card">${legend(M)}<div class="chart-box"><canvas id="c2" aria-label="Durchschnittliche Gründlichkeit pro Zeitraum"></canvas></div>${tableToggle('t2')}</div>
    <h2>Nach Raum</h2>
    <div class="card">${legend(M)}<div class="chart-box tall"><canvas id="c3" aria-label="Anzahl pro Raum"></canvas></div>
      <table style="margin-top:10px"><thead><tr><th>Raum</th>${M.map((m) => `<th>${esc(m.name)}</th>`).join('')}</tr></thead><tbody>
      ${d.rooms.map((r) => `<tr><td>${esc(r.icon)} ${esc(r.name)}</td>${M.map((m) => {
        const x = ses.filter((s) => s.room_id === r.id && s.member_id === m.id);
        return `<td>${x.length}× · ${pct(avg(x.map(thor)))}</td>`;
      }).join('')}</tr>`).join('')}
      </tbody></table>
      <div class="muted small" style="margin-top:6px">Anzahl · durchschnittliche Gründlichkeit</div>
    </div>`}
    <h2>Letzte Einträge</h2>
    <div class="card" style="padding:4px 14px">
      ${d.sessions.slice(0, 25).map((s) => `
        <div class="hist">
          <span class="dot" style="background:${colorOf(d.byMember[s.member_id])}"></span>
          <span class="grow">${esc(d.byRoom[s.room_id]?.icon)} ${esc(d.byRoom[s.room_id]?.name)} <span class="muted small">· ${esc(d.byMember[s.member_id]?.name)} · ${fmtDate(s.done_at)}</span></span>
          <span class="pct">${pct(thor(s))}</span>
          <button class="x" data-del="${s.id}" aria-label="Eintrag löschen">×</button>
        </div>`).join('') || '<p class="muted small">Noch keine Einträge.</p>'}
    </div>`;

  app.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => { S.range = b.dataset.r; rerender(); }));
  app.querySelectorAll('[data-share]').forEach((b) => (b.onclick = () => { S.shareBy = b.dataset.share; rerender(); }));
  app.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Diesen Eintrag wirklich löschen?')) return;
    await guard(async () => { await api.deleteSession(b.dataset.del); await refresh(); rerender(); toast('Gelöscht'); });
  }));
  if (ses.length) drawCharts(ses, from, M);
}

const legend = (M) => `<div class="legend">${M.map((m) => `<span><span class="dot" style="background:${colorOf(m)}"></span>${esc(m.name)}</span>`).join('')}</div>`;
const tableToggle = (id) => `<details><summary class="small">Als Tabelle</summary><div id="${id}"></div></details>`;

async function drawCharts(ses, from, M) {
  const Chart = await guard(loadChart);
  if (!Chart || !document.getElementById('c1')) return;
  charts.splice(0).forEach((c) => c.destroy());
  const css = getComputedStyle(document.documentElement);
  const text = css.getPropertyValue('--muted').trim(), grid = css.getPropertyValue('--line').trim(), surface = css.getPropertyValue('--card').trim();
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.color = text;
  const d = S.d;
  const { monthly, buckets } = bucketsFor(S.range, from);
  const inB = (s, b) => { const t = new Date(s.done_at); return t >= b.from && t < b.to; };
  const labels = buckets.map((b) => b.label);
  const base = {
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: 'index', intersect: false },
    plugins: { legend: { display: false }, tooltip: { padding: 10, boxPadding: 4, usePointStyle: true } },
    scales: {
      x: { grid: { display: false }, border: { color: grid }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: monthly ? 12 : 7 } },
      y: { beginAtZero: true, grid: { color: grid }, border: { display: false }, ticks: { precision: 0, maxTicksLimit: 5 } },
    },
  };

  // 1) Anzahl pro Zeitraum, gestapelt
  const counts = M.map((m) => buckets.map((b) => ses.filter((s) => s.member_id === m.id && inB(s, b)).length));
  charts.push(new Chart(document.getElementById('c1'), {
    type: 'bar',
    data: { labels, datasets: M.map((m, i) => ({ label: m.name, data: counts[i], backgroundColor: colorOf(m), borderColor: surface, borderWidth: { top: 2 }, borderRadius: 4, borderSkipped: false, maxBarThickness: 28 })) },
    options: { ...base, scales: { x: { ...base.scales.x, stacked: true }, y: { ...base.scales.y, stacked: true } } },
  }));
  fillTable('t1', labels, M, counts, (v) => v);

  // 2) Gründlichkeit pro Zeitraum
  const th = M.map((m) => buckets.map((b) => { const a = avg(ses.filter((s) => s.member_id === m.id && inB(s, b)).map(thor)); return a == null ? null : Math.round(a * 100); }));
  charts.push(new Chart(document.getElementById('c2'), {
    type: 'line',
    data: { labels, datasets: M.map((m, i) => ({ label: m.name, data: th[i], borderColor: colorOf(m), backgroundColor: colorOf(m), borderWidth: 2, pointRadius: 4, pointHoverRadius: 6, pointBorderColor: surface, pointBorderWidth: 2, spanGaps: true, tension: 0.25 })) },
    options: { ...base, scales: { ...base.scales, y: { ...base.scales.y, beginAtZero: false, suggestedMin: 50, max: 100, ticks: { callback: (v) => v + ' %', maxTicksLimit: 5 } } },
      plugins: { ...base.plugins, tooltip: { ...base.plugins.tooltip, callbacks: { label: (c) => ` ${c.dataset.label}: ${c.parsed.y == null ? '–' : c.parsed.y + ' %'}` } } } },
  }));
  fillTable('t2', labels, M, th, (v) => (v == null ? '–' : v + ' %'));

  // 3) pro Raum
  charts.push(new Chart(document.getElementById('c3'), {
    type: 'bar',
    data: {
      labels: d.rooms.map((r) => r.name),
      datasets: M.map((m) => ({ label: m.name, data: d.rooms.map((r) => ses.filter((s) => s.room_id === r.id && s.member_id === m.id).length), backgroundColor: colorOf(m), borderRadius: 4, borderSkipped: 'start', maxBarThickness: 16, categoryPercentage: 0.7, barPercentage: 0.9 })),
    },
    options: { ...base, indexAxis: 'y', interaction: { mode: 'index', intersect: false, axis: 'y' },
      scales: { y: { grid: { display: false }, border: { color: grid } }, x: { beginAtZero: true, grid: { color: grid }, border: { display: false }, ticks: { precision: 0, maxTicksLimit: 5 } } } },
  }));
}

function fillTable(id, labels, M, rows, fmt) {
  const el = document.getElementById(id);
  if (!el) return;
  el.innerHTML = `<table><thead><tr><th>Zeitraum</th>${M.map((m) => `<th>${esc(m.name)}</th>`).join('')}</tr></thead><tbody>
    ${labels.map((l, i) => `<tr><td>${esc(l)}</td>${rows.map((r) => `<td>${fmt(r[i])}</td>`).join('')}</tr>`).reverse().join('')}</tbody></table>`;
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => S.d && rerender());

// ------------------------------------------------------------
// Einstellungen
// ------------------------------------------------------------
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;

async function pushState() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return 'unsupported';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && (await reg.pushManager.getSubscription());
  return sub ? 'on' : Notification.permission === 'denied' ? 'denied' : 'off';
}

async function renderSettings() {
  const d = S.d;
  if (S.editRoom == null) S.editRoom = d.rooms[0]?.id;
  const ps = await pushState();
  const freqLabel = (t) => (!t.interval_days ? '' : t.interval_days >= 60 ? '<span class="tag">selten</span>' : '<span class="tag">gelegentlich</span>');
  const tasks = d.tasksOf(S.editRoom);

  app.innerHTML = `
    <h1>Mehr</h1>
    <h2>Profil</h2>
    <div class="card">
      <label for="nm" style="margin-top:0">Dein Name</label>
      <div class="row"><span class="dot" style="background:${colorOf(d.meM)}"></span><input id="nm" value="${esc(d.meM.name)}" maxlength="30"></div>
    </div>

    <h2>Benachrichtigungen</h2>
    <div class="card">
      <p style="margin-top:0">Sonntags um 18 Uhr fragt dich die App, wann du in der Woche putzen willst. An geplanten Tagen erinnert sie dich um 9 Uhr.</p>
      ${DEMO ? '<p class="muted small">Im Demo-Modus nicht verfügbar.</p>'
        : isIOS && !standalone ? '<div class="banner">Auf dem iPhone funktionieren Benachrichtigungen nur, wenn die App auf dem Home-Bildschirm liegt: In Safari auf <b>Teilen</b> tippen, dann <b>„Zum Home-Bildschirm“</b>. Danach die App von dort öffnen.</div>'
        : ps === 'unsupported' ? '<p class="muted small">Dieser Browser unterstützt keine Push-Benachrichtigungen.</p>'
        : ps === 'denied' ? '<p class="muted small">Benachrichtigungen sind blockiert. Erlaube sie in den iPhone-Einstellungen unter Mitteilungen → Schönes Schrubben.</p>'
        : `<div class="row">
             <button id="push" class="${ps === 'on' ? 'secondary' : ''} grow">${ps === 'on' ? 'Aktiv ✓ – ausschalten' : 'Benachrichtigungen aktivieren'}</button>
             ${ps === 'on' ? '<button id="ptest" class="secondary">Test</button>' : ''}
           </div>`}
    </div>

    <h2>To-dos verwalten</h2>
    <div class="chips" style="margin:0 0 10px;--me:var(--accent)">
      ${d.rooms.map((r) => `<button class="chip" data-er="${r.id}" aria-pressed="${S.editRoom === r.id}">${esc(r.icon)} ${esc(r.name)}</button>`).join('')}
    </div>
    <div class="card" style="padding:2px 14px">
      ${tasks.map((t) => `
        <div class="task-edit">
          <div class="grow">${t.section ? `<div class="muted small">${esc(t.section)}</div>` : ''}${esc(t.title)} ${freqLabel(t)}</div>
          <button class="ghost" data-edit="${t.id}">Ändern</button>
        </div>`).join('') || '<p class="muted small">Keine To-dos.</p>'}
    </div>
    <button class="secondary block" id="add">+ To-do hinzufügen</button>

    <h2>Konto</h2>
    <div class="card">
      ${!standalone && !DEMO ? '<p class="muted small" style="margin-top:0">Tipp: Füge die App über Teilen → „Zum Home-Bildschirm“ hinzu, dann startet sie wie eine echte App.</p>' : ''}
      <button class="danger" id="logout" style="padding-left:0">${DEMO ? 'Demo-Daten zurücksetzen' : 'Abmelden'}</button>
    </div>
    <dialog id="dlg"></dialog>`;

  const nm = document.getElementById('nm');
  nm.onchange = () => guard(async () => {
    const name = nm.value.trim(); if (!name) return;
    await api.updateMember(d.me, { name }); d.meM.name = name; toast('Name gespeichert');
  });
  app.querySelectorAll('[data-er]').forEach((b) => (b.onclick = () => { S.editRoom = +b.dataset.er; rerender(); }));
  app.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => editTask(d.tasks.find((t) => t.id === +b.dataset.edit))));
  document.getElementById('add').onclick = () => editTask({ room_id: S.editRoom, section: null, title: '', interval_days: null, sort: (tasks.at(-1)?.sort ?? -1) + 1 });
  document.getElementById('logout').onclick = async () => { await api.signOut(); location.hash = ''; location.reload(); };
  document.getElementById('push')?.addEventListener('click', togglePush);
  document.getElementById('ptest')?.addEventListener('click', () => guard(async () => { await api.testPush(); toast('Test gesendet – kommt gleich an'); }));
}

function editTask(t) {
  const d = S.d;
  const dlg = document.getElementById('dlg');
  const sections = [...new Set(d.tasksOf(t.room_id).map((x) => x.section).filter(Boolean))];
  dlg.innerHTML = `
    <form method="dialog" id="tf">
      <b>${t.id ? 'To-do ändern' : 'Neues To-do'} · ${esc(d.byRoom[t.room_id]?.name)}</b>
      <label for="tt">Aufgabe</label><input id="tt" value="${esc(t.title)}" required>
      <label for="ts">Bereich (optional)</label><input id="ts" list="secs" value="${esc(t.section || '')}" placeholder="z. B. Dusche">
      <datalist id="secs">${sections.map((s) => `<option value="${esc(s)}">`).join('')}</datalist>
      <label for="tf2">Wie oft?</label>
      <select id="tf2">
        <option value="" ${!t.interval_days ? 'selected' : ''}>Jedes Mal</option>
        <option value="21" ${t.interval_days && t.interval_days < 60 ? 'selected' : ''}>Gelegentlich (alle ~3 Wochen)</option>
        <option value="90" ${t.interval_days >= 60 ? 'selected' : ''}>Selten (alle ~3 Monate)</option>
      </select>
      <div class="row" style="margin-top:18px">
        ${t.id ? '<button type="button" class="danger" id="tdel">Löschen</button>' : ''}
        <span class="grow"></span>
        <button type="button" class="secondary" id="tcancel">Abbrechen</button>
        <button id="tsave">Speichern</button>
      </div>
    </form>`;
  dlg.showModal();
  document.getElementById('tcancel').onclick = () => dlg.close();
  const save = async (patch) => {
    await guard(async () => { await api.upsertTask(patch); await refresh(); dlg.close(); rerender(); toast('Gespeichert'); });
  };
  document.getElementById('tf').onsubmit = (e) => {
    e.preventDefault();
    const title = document.getElementById('tt').value.trim(); if (!title) return;
    const iv = document.getElementById('tf2').value;
    save({ ...(t.id ? { id: t.id } : {}), room_id: t.room_id, title, section: document.getElementById('ts').value.trim() || null, interval_days: iv ? +iv : null, sort: t.sort, archived: false });
  };
  document.getElementById('tdel')?.addEventListener('click', () => { if (confirm('To-do löschen? Die Statistik bleibt erhalten.')) save({ id: t.id, archived: true }); });
}

function urlB64ToUint8Array(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
async function togglePush() {
  await guard(async () => {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await api.deletePushSub(sub.endpoint); await sub.unsubscribe(); toast('Benachrichtigungen aus');
    } else {
      if (!CONFIG.VAPID_PUBLIC_KEY) throw new Error('VAPID-Schlüssel fehlt in config.js');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Benachrichtigungen nicht erlaubt');
      const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(CONFIG.VAPID_PUBLIC_KEY) });
      await api.savePushSub(s); toast('Benachrichtigungen aktiv 🔔');
    }
  });
  rerender();
}

boot();
