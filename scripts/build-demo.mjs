// Baut demo.html: eine Datei im Demo-Modus (für die Vorschau)
import { readFileSync, writeFileSync } from 'node:fs';
const r = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const strip = (s) => s.replace(/^import .*?;\s*$/gm, '').replace(/^export (const|function|async function)/gm, '$1');
const js = [
  "const CONFIG = { SUPABASE_URL: '', SUPABASE_ANON_KEY: '', VAPID_PUBLIC_KEY: '' };",
  strip(r('seed.js')), strip(r('api.js')), strip(r('app.js')).replace("navigator.serviceWorker.register('sw.js').catch(() => {});", '{}'),
].join('\n');
let html = r('index.html')
  .replace('<link rel="stylesheet" href="style.css">', `<style>${r('style.css')}</style>`)
  .replace(/<link rel="(manifest|apple-touch-icon|icon)"[^>]*>\n?/g, '')
  .replace('<script type="module" src="app.js"></script>', `<script type="module">\n${js}\n</script>`)
  .replace('<title>Schönes Schrubben</title>', '<title>Schönes Schrubben – Demo</title><meta name="claude:search" content="Demo of a shared cleaning schedule app for two people. Rooms with checklists, weekly planning and statistics on who cleaned how often and how thoroughly. Mobile chore tracker with sample data.">');
writeFileSync(new URL('../demo.html', import.meta.url), html);
console.log('demo.html', html.length);
