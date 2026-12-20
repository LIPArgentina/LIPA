'use strict';

const verano = require('../../frontend/verano/torneo');

// Las ediciones de liga y el RAD se calculan por separado. Cada fuente
// devuelve torneos con sus partidos agrupados para la ficha individual.
async function getPlayerTournaments(pool, playerId) {
  if (!Number.isSafeInteger(Number(playerId)) || Number(playerId) < 1) return null;
  try {
    const { rows } = await pool.query(
      `SELECT datos->'teams' AS teams, datos->'sheets' AS sheets
         FROM verano_equipos WHERE torneo=$1`, ['verano-tercera']
    );
    return verano.playerHistory(rows[0], playerId);
  } catch (error) {
    // El torneo crea su tabla al abrir la grilla por primera vez.
    if (error.code === '42P01') return [];
    console.error('No se pudo consultar el historial de torneos', error.message);
    return null;
  }
}

module.exports = { getPlayerTournaments };
