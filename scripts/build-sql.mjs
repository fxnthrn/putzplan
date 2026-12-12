// Erzeugt supabase/schema.sql aus schema-base.sql + seed.js
import { readFileSync, writeFileSync } from 'node:fs';
import { SEED_ROOMS, seedTasks } from '../seed.js';

const q = (s) => (s == null ? 'null' : `'${String(s).replace(/'/g, "''")}'`);
let sql = readFileSync(new URL('./schema-base.sql', import.meta.url), 'utf8');

sql += `do $$
begin
  if not exists (select 1 from public.rooms) then
    insert into public.rooms (id, name, icon, sort) values
${SEED_ROOMS.map((r, i) => `      (${r.id}, ${q(r.name)}, ${q(r.icon)}, ${i})`).join(',\n')};
    insert into public.tasks (room_id, section, title, interval_days, sort) values
${seedTasks().map((t) => `      (${t.room_id}, ${q(t.section)}, ${q(t.title)}, ${t.interval_days ?? 'null'}, ${t.sort})`).join(',\n')};
    perform setval('public.rooms_id_seq', (select max(id) from public.rooms));
  end if;
end $$;
`;
writeFileSync(new URL('../supabase/schema.sql', import.meta.url), sql);
console.log('schema.sql geschrieben');
