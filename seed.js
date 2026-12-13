// Startdaten: Räume und To-dos. interval = null → jedes Mal,
// 21 → gelegentlich (alle ~3 Wochen), 90 → selten (alle ~3 Monate)
export const SEED_ROOMS = [
  {
    id: 1, name: 'Bad', icon: '🛁', tasks: [
      ['Dusche', 'Dusche innen und außen putzen'],
      ['Dusche', 'Oberflächen mit Reiniger reinigen'],
      ['Dusche', 'Fugen schrubben'],
      ['Dusche', 'Ritzen der Türen reinigen'],
      ['Dusche', 'Armaturen mit Glasreiniger reinigen'],
      ['Dusche', 'Bürste von Haaren befreien'],
      ['Dusche', 'Shampooflaschen sortieren'],
      ['Toilette', 'Schüssel, Brille und Deckel mit Schwamm und Scheuermilch schrubben'],
      ['Toilette', 'Rohr von außen reinigen'],
      ['Toilette', 'Fliesen hinter der Toilette putzen'],
      ['Waschbecken & Spiegel', 'Spiegel abwischen'],
      ['Waschbecken & Spiegel', 'Regal vom Spiegel abwischen'],
      ['Waschbecken & Spiegel', 'Waschbecken und Armaturen abwischen'],
      ['Waschbecken & Spiegel', 'Zahnputzbecherhalter abwischen'],
      ['Waschbecken & Spiegel', 'Schrank von vorne abwischen'],
      ['Allgemein', 'Waschmaschine oben wischen (Ritzen mit Bürste) und Seiten abwischen'],
      ['Allgemein', 'Regale entstauben, ggf. wischen'],
      ['Allgemein', 'Unter den Körben wischen'],
      ['Allgemein', 'Heizung abwischen'],
      ['Allgemein', 'Mülleimer abwischen'],
      ['Allgemein', 'Saugen'],
      ['Allgemein', 'Wischen'],
    ],
  },
  {
    id: 2, name: 'Küche', icon: '🍳', tasks: [
      [null, 'Kühlschrank ausräumen und Regalbretter abwischen'],
      [null, 'Griffleisten der Schubladen wischen'],
      [null, 'Schubladen aussaugen und auswischen'],
      [null, 'Seifenschale und Becher reinigen'],
      [null, 'Gewürzgläser reinigen'],
      [null, 'Öl-Schale reinigen'],
      [null, 'Vorräte checken (Reis, Linsen & Co.)'],
      [null, 'Müsli- und Nussvorrat checken'],
      [null, 'Saugen'],
      [null, 'Wischen'],
    ],
  },
  {
    id: 3, name: 'Wohnzimmer', icon: '🛋️', tasks: [
      [null, 'Aufräumen'],
      [null, 'Glasvitrine mit Glasreiniger säubern'],
      [null, 'Wohnzimmertisch und Tylko abwischen'],
      [null, 'Tisch abwischen'],
      [null, 'Fensterbretter abwischen'],
      [null, 'Lampe abstauben'],
      [null, 'Saugen (inkl. Bodenleisten)'],
      [null, 'In den Sofaritzen saugen', 21],
      [null, 'Fenster reinigen', 21],
      [null, 'Sofabezüge waschen', 90],
    ],
  },
  {
    id: 4, name: 'Schlafzimmer', icon: '🛏️', tasks: [
      [null, 'Aufräumen'],
      [null, 'Nachttische abwischen'],
      [null, 'Bücher absaugen und Regal wischen'],
      [null, 'Fake-Kallax wischen und Bücher abstauben'],
      [null, 'Grünes Sofa absaugen'],
      [null, 'Fensterbrett abwischen'],
      [null, 'Saugen'],
    ],
  },
  {
    id: 5, name: 'Flur', icon: '🚪', tasks: [
      [null, 'Saugen (inkl. Bodenleisten)'],
      [null, 'Wischen'],
      [null, 'Vorne bei den Schlüsseln abwischen'],
      [null, 'Schuhregal aufräumen'],
      [null, 'Garderobe aufräumen'],
      [null, 'Schrankecke aufräumen'],
      [null, 'Pfand sortieren, ggf. Getränke nachbestellen'],
    ],
  },
  {
    id: 6, name: 'Ganze Wohnung', icon: '🏠', tasks: [
      [null, 'Ganze Wohnung saugen (alle Räume inkl. Bodenleisten)'],
    ],
  },
];

export function seedTasks() {
  const out = [];
  let id = 1;
  for (const r of SEED_ROOMS) {
    r.tasks.forEach(([section, title, interval], i) => {
      out.push({ id: id++, room_id: r.id, section, title, interval_days: interval ?? null, sort: i, archived: false });
    });
  }
  return out;
}
