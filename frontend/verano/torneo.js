(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./reglas'),require('../torneos/mesas'));
  else root.TorneoVerano = factory(root.Verano,root.LipaMesas);
})(globalThis, function(rules,mesas) {
  'use strict';
  const {check} = rules;

  function create(order, catalog) {
    check(Array.isArray(order) && order.length >= 2 && new Set(order).size === order.length,
      'Seleccioná al menos dos equipos diferentes en el orden del sorteo.');
    const teams = order.map((id,i) => {
      const team = catalog.find(t => t.id === id);
      check(team, 'El equipo no figura entre los inscriptos de 3.ª.');
      check(team.players.length >= 5, team.nombre + ' no tiene cinco jugadores activos.');
      return {id,nombre:team.nombre,position:i+1};
    });
    return {teams,sheets:{}};
  }

  // Las reservas anteriores a la asignación por individual corresponden al primero.
  function slots(entry){
    return entry?.slots || [entry?.mesa ? {mesa:entry.mesa,piso:entry.piso} : null,null,null];
  }

  function update(event,catalog,actor,action,enabledTables=null) {
    check(actor==='admin','Solo la Comisión puede modificar la grilla.',403);
    const revision=event.revision??0;
    if(action.type==='reset'){
      check(action.confirm===true,'Confirmá que querés vaciar la grilla.');
      check(action.revision===revision,'La grilla cambió. Actualizá y revisá los cambios antes de vaciarla.',409);
      // Invalidar también planillas abiertas que nunca se guardaron.
      const cleared={...event.cleared};
      for(const m of rules.bracket(event.teams,event.sheets).matches){
        cleared[m.id]=(event.sheets[m.id]?.version??cleared[m.id]??0)+1;
      }
      event.cleared=cleared;
      event.sheets={};
      delete event.history;
      delete event.mesas;
      delete event.startedAt;
      event.resetRevision=revision+1;
    }else{
      updateMatch(event,catalog,action,enabledTables);
    }
    event.revision=revision+1;
  }

  function updateMatch(event,catalog,action,enabledTables){
    const {id,type,players,scores,penalties}=action;
    check(['save','validate','correct','mesa'].includes(type),'Acción inválida.');
    const tree=rules.bracket(event.teams,event.sheets);
    const match=tree.matches.find(m=>m.id===id);
    check(match?.a && match.b,'Los dos equipos deben estar definidos.',409);
    const sides=[match.a,match.b];
    if(type==='mesa'){
      check((action.resetRevision??0)===(event.resetRevision??0),'La grilla se vació. Actualizá la página.',409);
      check(!match.winner && !match.bye && sides.every((s,i)=>s===action.sides?.[i]),
        'Cambió el cruce. Actualizá la grilla.',409);
      const active=mesas.active(event.mesas,tree);
      const index=action.slot===undefined?0:action.slot;
      check(Number.isInteger(index) && index>=0 && index<match.tableCount,'Posición de mesa inválida.');
      const assigned=Array.from({length:match.tableCount},(_,i)=>slots(active[id])[i]??null);
      const current=assigned[index];
      check(action.previous===(current?current.piso+'-'+current.mesa:''),
        'La mesa cambió. Actualizá la grilla.',409);
      const {mesa,piso}=action;
      if(mesa===null && piso===null)assigned[index]=null;
      else {
        check(typeof piso==='string' && mesas.valid(mesa,piso),'Mesa o piso inválido.');
        check(!enabledTables || enabledTables.includes(piso+'-'+mesa),'Mesa deshabilitada para el torneo.',409);
        check(!Object.values(active).flatMap(slots).some(t=>t?.mesa===mesa && t.piso===piso),'La mesa ya está ocupada.',409);
        assigned[index]={mesa,piso};
      }
      if(assigned.some(Boolean))active[id]={a:match.a,b:match.b,slots:assigned};
      else delete active[id];
      if(assigned.every(Boolean)){
        event.startedAt??={};
        event.startedAt[id]??=new Date().toISOString();
      }
      event.mesas=active;
      return;
    }
    const previous=event.sheets[id];
    const mandatory=rules.requiresPair(match,previous);
    check((previous?.version ?? event.cleared?.[id] ?? 0)===action.version && sides.every((s,i)=>s===action.sides?.[i]),
      'La planilla cambió. Actualizá y revisá los datos.',409);
    const teams=sides.map(s=>catalog.find(t=>t.id===s));
    if(type==='correct'){
      check(previous?.final,'Solo se puede corregir un resultado validado.',409);
      const {lineups,names}=rules.formation(players,teams,previous,scores,mandatory);
      const final=rules.result(scores,penalties,sides,mandatory);
      check(JSON.stringify(lineups)!==JSON.stringify(previous.lineups) ||
        JSON.stringify(scores)!==JSON.stringify(previous.scores) || final.penalties!==previous.penalties,
        'Modificá la formación o el resultado antes de confirmar.');
      const changes=rules.impact(event,id,final);
      check(Array.isArray(action.confirmChanges) && changes.length===action.confirmChanges.length &&
        changes.every((change,i)=>{
          const accepted=action.confirmChanges[i];
          return accepted?.id===change.id && accepted.version===change.version &&
            JSON.stringify(accepted.before)===JSON.stringify(change.before) &&
            JSON.stringify(accepted.after)===JSON.stringify(change.after);
        }), 'Cambiaron los cruces afectados. Volvé a abrir la planilla y revisá la corrección.',409);
      const corrected={...previous,lineups,names,scores,penalties:final.penalties,final,version:previous.version+1};
      if(previous.final.winner!==final.winner)corrected.winnerChangedAt=new Date().toISOString();
      const archived=changes.filter(c=>event.sheets[c.id]).map(c=>({id:c.id,sheet:event.sheets[c.id]}));
      event.history??=[];
      event.history.push({at:new Date().toISOString(),id,previous,corrected,archived});
      event.cleared??={};
      for(const entry of archived){
        event.cleared[entry.id]=entry.sheet.version+1;
        delete event.sheets[entry.id];
      }
      if(event.startedAt)for(const change of changes)delete event.startedAt[change.id];
      event.sheets[id]=corrected;
      if(event.mesas)event.mesas=mesas.active(event.mesas,rules.bracket(event.teams,event.sheets));
      return;
    }
    check(!previous?.final,'Este cruce ya está confirmado.',409);
    const {lineups,names}=rules.formation(players,teams,undefined,scores,mandatory);
    check(Array.isArray(scores) && [3,4].includes(scores.length),'Cantidad incorrecta de partidos.');
    scores.forEach((row,i)=>{
      const goal=i===3?4:5;
      check(Array.isArray(row) && row.length===2 && row.every(n=>n===null || (Number.isInteger(n)&&n>=0&&n<=goal)) &&
        !(row[0]===goal && row[1]===goal),'Marcador inválido en el partido '+(i+1)+'.');
    });
    const state=rules.summary(scores,mandatory);
    check(state.doubles || scores.length===3,'Solo se juega la pareja después de un 2-1.');
    check(penalties==null || (state.needsPenalties && sides.includes(penalties)),'Solo hay penales si empatan en puntos y triángulos.');
    const sheet={sides,lineups,names,scores,penalties:penalties??null,version:action.version+1};
    if(type==='validate') {
      sheet.final=rules.result(scores,penalties,sides,mandatory);
      if(event.mesas)delete event.mesas[id];
      sheet.validatedAt=new Date().toISOString();
    }
    if(type==='save')sheet.savedAt=new Date().toISOString();
    event.sheets[id]=sheet;
  }

  function view(event,catalog,actor) {
    const admin=actor==='admin';
    if (!event) return {actor,teams:[],catalog:admin?catalog.map(({id,nombre,players})=>({id,nombre,count:players.length})):[]};
    const sheets=Object.fromEntries(Object.entries(event.sheets).filter(([,s])=>admin || s.final || s.sides.includes(actor)));
    const teams=event.teams.map(t=>({...t,players:admin?(catalog.find(c=>c.id===t.id)?.players||[]):[]}));
    return {teams,sheets,actor,startedAt:event.startedAt||{},serverTime:Date.now(),mesas:Object.fromEntries(Object.entries(event.mesas||{}).map(([id,t])=>[id,slots(t)])),...(admin?{revision:event.revision??0,resetRevision:event.resetRevision??0,history:event.history||[],cleared:event.cleared||{}}:{})};
  }
  // Solo cuentan los partidos efectivamente disputados en la versión vigente.
  function playerHistory(event,playerId) {
    if(!event || !playerId)return [];
    const id=String(playerId);
    const teams=new Map(event.teams.map(team=>[team.id,team.nombre]));
    const games=[];
    const tree=rules.bracket(event.teams,event.sheets);
    for(const match of tree.matches){
      const sheet=event.sheets[match.id];
      if(!sheet?.final || !match.winner)continue;
      const side=sheet.lineups.findIndex(ids=>ids.includes(id));
      if(side<0)continue;
      const slot=sheet.lineups[side].indexOf(id);
      const pair=slot>=3;
      const row=sheet.final.scores[pair?3:slot];
      if(!row)continue;
      const rival=1-side;
      games.push({
        matchId:match.id,stage:match.label,validatedAt:sheet.validatedAt || null,
        type:pair?'pair':'individual',position:pair?null:slot+1,
        team:teams.get(sheet.sides[side]),opponentTeam:teams.get(sheet.sides[rival]),
        partner:pair?sheet.names[side][slot===3?4:3]:null,
        opponents:pair?sheet.names[rival].slice(3,5):[sheet.names[rival][slot]],
        score:[row[side],row[rival]],won:row[side]>row[rival],
        teamScore:[sheet.final.points[side],sheet.final.points[rival]],
        teamTotals:[sheet.final.totals[side],sheet.final.totals[rival]],
        penalties:sheet.final.penalties ? teams.get(sheet.final.penalties) : null
      });
    }
    if(!games.length)return [];
    return [{id:'verano-tercera',name:'5 de VERANO',category:'3.ª División',discipline:'Bola 10',games:games.reverse()}];
  }
  return {create,update,view,playerHistory};
});
