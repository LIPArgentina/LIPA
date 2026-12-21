'use strict';

const verano = require('../../frontend/verano/torneo');

// Las ediciones de liga y el RAD se calculan por separado. Cada fuente
// devuelve torneos con sus partidos agrupados para la ficha individual.
async function getPlayerTournaments(pool, playerId) {
  if (!Number.isSafeInteger(Number(playerId)) || Number(playerId) < 1) return null;
  const events=[];
  try {
    const {rows}=await pool.query(`SELECT i.id::text AS inscription
      FROM torneo_inscripciones i JOIN jugadores j ON j.id=$1
      WHERE i.jugador_id=j.id OR (i.jugador_id IS NULL AND i.dni::text=j.dni::text AND j.dni::text<>'')`,[playerId]);
    events.push(...require('./fin2026').history(rows.map(r=>r.inscription)));
  } catch(error){
    if(error.code!=='42P01')console.error('Historial Fin de Año:',error.message);
  }
  try {
    const { rows } = await pool.query(
      `SELECT datos->'teams' AS teams, datos->'sheets' AS sheets
         FROM verano_equipos WHERE torneo=$1`, ['verano-tercera']
    );
    return [...verano.playerHistory(rows[0], playerId),...events];
  } catch (error) {
    // El torneo crea su tabla al abrir la grilla por primera vez.
    if (error.code === '42P01') return events;
    console.error('No se pudo consultar el historial de torneos', error.message);
    return events.length?events:null;
  }
}

module.exports = { getPlayerTournaments };
