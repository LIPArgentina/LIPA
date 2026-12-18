const test = require('node:test');
const assert = require('node:assert/strict');
process.env.DATABASE_URL ||= 'postgres://test:test@127.0.0.1:1/test';
const {
  buildConsultaCalendar, buildConsultaPlayerIdentities, buildConsultaEventHistory,
  consultaEventsForEdition, aggregateConsultaEvents, buildConsultaTeamPlayers, consultaPlayerSuggestions,
  buildConsultasRadRanking
} = require('../src/routes/cruces.routes.db').__test;

const jornada = (edicion, date, local, visitante, reprogramadoPara) => ({
  edicion, data: { fechas: [{ date, tablas: [{ equipos: [
    { equipo: local, categoria: 'local', reprogramadoPara },
    { equipo: visitante, categoria: 'visitante' }
  ] }] }] }
});
const fixtures = [
  jornada(5, '2026-03-16', 'THE WEST', 'ALBA'),
  jornada(6, '2026-07-27', 'TAKOS PRO', 'TOMAS'),
  jornada(6, '2026-09-07', 'VICTORIA', 'OLDIES', '2026-10-20'),
  jornada(7, '2026-10-15', 'LEGENDARIOS', 'EL TREBOL')
];
const calendar = buildConsultaCalendar(fixtures, [
  { edicion: 6, data: { rounds: [{ legs: [{ date: '2026-10-23', home: { team: 'THE WEST' }, away: { team: 'ALBA' } }] }] } }
]);

test('fixture y llave prevalecen sobre el corte de fechas y la edición archivada', () => {
  assert.equal(calendar.editionFor('2026-08-03', 'oldies', 'alba', 5), 6);
  assert.equal(calendar.editionFor('2026-10-20', 'victoria', 'oldies3ra_tercera', 7), 6);
  assert.equal(calendar.editionFor('2026-10-23', 'thewest', 'albapool', 7), 6);
  assert.equal(calendar.editionFor('2026-11-05', 'oldies', 'alba', 5), 7);
  assert.equal(calendar.editionFor('2026-05-11', 'victoria', 'oldies', 6), 5);
  assert.equal([...calendar.keys()].length, 5);
  assert.equal([...calendar.keys()].length, 5);
});

const registry = (category, rows) => buildConsultaPlayerIdentities(rows.map(([id, nombre, slug_base]) => ({
  id, nombre, slug_base
})), category);
const validated = ({ date, edition, team, rival, name, id, scores, mates = [] }) => ({
  fechaISO: date, category: 'segunda', edition, localSlug: team, localName: team,
  visitanteSlug: rival, visitanteName: rival,
  localPlanilla: { individuales: [name], jugadorIds: { individuales: [id] }, pareja1: mates },
  visitantePlanilla: { individuales: ['Rival'] },
  local: { scoreRows: [scores[0], 0, 0, 0, 0, 0, 0, 4] },
  visitante: { scoreRows: [scores[1], 0, 0, 0, 0, 0, 0, 2] }
});
const archived = (date, team, rival, name, id, score) => ({
  fecha_iso: date, edicion: 5, equipo_slug: team, rival_slug: rival, equipo_nombre: team, rival_nombre: rival,
  jugador_nombre: name, jugador_id: id, slot: 1, modalidad: 'individual',
  triangulos_favor: score, triangulos_contra: 1, resultado: 'ganado'
});

test('Sergio tiene un solo historial entre ediciones y clubes sin contar dos veces lo ya validado', () => {
  const identities = registry('segunda', [
    [2530, 'Sergio Pereyra', 'eltrebolmoreno'], [2530, 'Sergio Pereyra', 'thewest'], [2530, 'Sergio Pereyra', 'legendarios']
  ]);
  const history = buildConsultaEventHistory([
    validated({ date: '2026-07-27', edition: 6, team: 'thewest', rival: 'alba', name: 'Sergio Pereira', id: 2530, scores: [6, 2], mates: ['Sergio Pereira', 'Compañero'] }),
    validated({ date: '2026-11-05', edition: 7, team: 'legendarios', rival: 'eltrebol', name: 'Sergio Pereyra', id: 2530, scores: [4, 6] })
  ], [
    archived('2026-07-27', 'west', 'albapool', 'Sergio Pereira', 2530, 2),
    archived('2026-04-20', 'eltrebolmoreno', 'alba', 'Sergio Pereira', null, 6)
  ], 'segunda', calendar, identities);
  const individual = history.filter((e) => e.playerId === 2530 && e.modality === 'individual');
  assert.equal(individual.length, 3);
  assert.deepEqual(individual.map((e) => e.edition), [7, 6, 5]);
  assert.equal(individual[1].triangulosFavor, 6);
  assert.equal(aggregateConsultaEvents(history).find((p) => p.id === 2530).played, 3);
  const sixth = consultaEventsForEdition(history, 6);
  const sixthRank = aggregateConsultaEvents(sixth);
  const team = buildConsultaTeamPlayers(sixth, { slug_base: 'thewest', display_name: 'THE WEST' }, sixthRank);
  assert.equal(team.players.find((p) => p.id === 2530).played, 1);
  assert.equal(team.pairPlayers.find((p) => p.id === 2530).played, 1);
  assert.equal(consultaPlayerSuggestions(history, [], 'Sergio Pereira', true)[0].id, 2530);
  const totalWest = buildConsultaTeamPlayers(history, { slug_base: 'thewest' }, aggregateConsultaEvents(history));
  assert.equal(totalWest.players.find((p) => p.id === 2530).played, 1);
  assert.equal(identities.resolveId(null, 'Sergio Pereira', 'eltrebolmoreno_segunda'), 2530);
});

test('las variantes verificadas se vinculan solo con su ficha y su club histórico', () => {
  const identities = registry('tercera', [
    [1384, 'Guillermo Antonio Ortega', 'duckhunter'],
    [1185, 'Cristian Georgiovich', 'academiadepool'],
    [42, 'Guillermo Ortega', 'otro-club']
  ]);
  assert.equal(identities.resolveId(null, 'Guillermo Ortega', 'duckhunter_tercera'), 1384);
  assert.equal(identities.resolveId(null, 'Guillermo Ortega', 'otro-club'), 42);
  assert.equal(identities.resolveId(null, 'Cristian Georgiovitch', 'academiadepool'), 1185);
  assert.equal(identities.resolveId(null, 'Cristian Georgiovitch', 'sin-padrón'), null);
  assert.equal(identities.resolveId(1384, 'Otra Persona', 'duckhunter', { discardConflict: true }), null);
});

test('dos homónimos del mismo club tienen estadísticas, parejas y selecciones separadas', () => {
  const team = { slug_base: 'eltreboldepacheco', display_name: 'EL TREBOL DE PACHECO' };
  const name = 'Jorge Rodriguez';
  const identities = registry('tercera', [[2781, name, team.slug_base], [2527, name, team.slug_base]]);
  const history = buildConsultaEventHistory([
    validated({ date: '2026-08-25', edition: 6, team: team.slug_base, rival: 'oldies', name, id: 2781, scores: [5, 2] }),
    validated({ date: '2026-09-01', edition: 6, team: team.slug_base, rival: 'alba', name, id: 2527, scores: [2, 5] })
  ], [], 'tercera', calendar, identities);
  const rank = aggregateConsultaEvents(history);
  const group = buildConsultaTeamPlayers(history, team, rank);
  assert.deepEqual(group.players.map((p) => [p.id, p.played, p.wins]), [[2781, 1, 1], [2527, 1, 0]]);
  const suggestions = consultaPlayerSuggestions(history, [], name, true);
  assert.equal(suggestions.length, 2);
  assert(suggestions.every((s) => s.label.endsWith(`#${s.id}`)));
});

test('el RAD común usa el máximo de partidos de cada edición, la Especial y el Total', () => {
  const editions = [
    [{ id: 1, played: 6, wins: 3 }, { id: 2, played: 8, wins: 5 }],
    [{ id: 1, played: 8, wins: 8 }, { id: 2, played: 10, wins: 8 }, { id: 3, played: 12, wins: 8 }],
    [{ id: 1, played: 5, wins: 3 }, { id: 2, played: 2, wins: 2 }, { id: 3, played: 13, wins: 8 }]
  ];
  const total = [{ id: 1, played: 19, wins: 14 }, { id: 2, played: 20, wins: 15 }, { id: 3, played: 25, wins: 16 }];
  for (const [rows, expectedMax] of [...editions, total].map((rows, i) => [rows, [8, 12, 13, 25][i]])) {
    const { radContext } = buildConsultasRadRanking(rows);
    assert.equal(radContext.formula, 'effectiveness_participation_harmonic');
    assert.equal(radContext.maxPlayed, expectedMax);
  }
  const ranking = buildConsultasRadRanking(editions[1]).ranking;
  assert.equal(ranking.find((p) => p.id === 1).rad, 80);
  assert.equal(ranking.find((p) => p.id === 2).rad, 81.6);
  assert.equal(ranking.find((p) => p.id === 3).rad, 80);
  const special = buildConsultasRadRanking(editions[2]).ranking;
  assert(special.find((p) => p.id === 1).rad > special.find((p) => p.id === 2).rad);
  assert.equal(buildConsultasRadRanking([{ id: 1, played: 0, wins: 0 }]).ranking[0].rad, 0);
});

test('la consulta grupal calcula la participación contra el máximo de la categoría, no del equipo', () => {
  const events = Array.from({ length: 8 }, () => ({
    modality: 'individual', playerKey: 'id:1', playerId: 1, registeredName: 'Jugador',
    teamSlug: 'oldies', teamName: 'OLDIES', result: 'ganado', triangulosFavor: 5, triangulosContra: 2
  }));
  const { ranking, radContext } = buildConsultasRadRanking([
    ...aggregateConsultaEvents(events), { id: 2, teamSlug: 'otro', played: 12, wins: 8 }
  ]);
  const group = buildConsultaTeamPlayers(events, { slug_base: 'oldies', display_name: 'OLDIES' }, ranking, [], radContext);
  assert.equal(group.players[0].rad, ranking.find((p) => p.id === 1).rad);
  assert.equal(group.players[0].rad, 80);
  assert.equal(group.players[0].radParticipation, 0.6667);
});
