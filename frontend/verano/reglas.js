(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../torneos/grilla-engine'));
  else root.Verano = factory(root.LipaBracket);
})(globalThis, function(engine) {
  'use strict';

  function check(ok, message, status = 422) {
    if (!ok) throw Object.assign(new Error(message), {status});
  }

  function lineup(ids, team, previous = [], sweep = false) {
    if(sweep && Array.isArray(ids) && ids.length===5 && ids[3]==='' && ids[4]==='')ids=ids.slice(0,3);
    const count=sweep && ids?.length===3 ? 3 : 5;
    check(Array.isArray(ids) && ids.length === count && ids.every(id => typeof id === 'string' && id),
      sweep?'Elegí los tres jugadores individuales.':'Elegí tres individuales y dos jugadores para la pareja.');
    check(new Set(ids).size === count, 'Un jugador no puede repetirse en la misma ronda.');
    check(ids.every((id,i) => id===previous[i] || team.players.some(p => p.id === id)), 'Hay jugadores que no pertenecen al plantel activo de ' + team.nombre + '.');
    return ids.slice();
  }

  function formation(players,teams,previous,scores,mandatory=false) {
    const sweep=!mandatory && Array.isArray(scores) && scores.length===3 && summary(scores).points.includes(3);
    check(Array.isArray(players) && players.length===2,'Falta una formación.');
    check(teams.every(Boolean),'Hay un equipo inactivo.');
    const lineups=teams.map((team,i)=>lineup(players[i],team,previous?.lineups[i],sweep));
    check(new Set(lineups.flat()).size===lineups.flat().length,'Un jugador figura en los dos equipos.');
    const names=lineups.map((ids,side)=>ids.map((id,i)=>id===previous?.lineups[side][i]
      ? previous.names[side][i] : teams[side].players.find(p=>p.id===id).nombre));
    return {lineups,names};
  }

  function race(pair, goal) {
    return Array.isArray(pair) && pair.length === 2 &&
      pair.every(n => Number.isInteger(n) && n >= 0 && n <= goal) &&
      pair[0] !== pair[1] && pair.includes(goal);
  }

  function summary(scores,mandatory=false) {
    const points = [0,0], totals = [0,0];
    function add(row, goal) {
      if (!race(row, goal)) return false;
      points[row.indexOf(goal)]++;
      totals[0] += row[0];
      totals[1] += row[1];
      return true;
    }
    const complete = [0,1,2].map(i => add(scores[i],5)).every(Boolean);
    const doubles = mandatory || (complete && !points.includes(3));
    const pairComplete = doubles && add(scores[3],4);
    const finished = complete && (!doubles || pairComplete);
    const tied = finished && points[0] === points[1];
    const needsPenalties = tied && totals[0] === totals[1];
    const decidingScore = tied ? totals : points;
    const winnerIndex = !finished || needsPenalties ? null : Number(decidingScore[1] > decidingScore[0]);
    return {points, totals, doubles, finished, tied, needsPenalties, winnerIndex};
  }

  function result(scores, penalties, sides, mandatory=false) {
    check(Array.isArray(scores) && [3,4].includes(scores.length), 'Cantidad de partidos incorrecta.');
    for (let i=0; i<3; i++) check(race(scores[i],5), 'Individual ' + (i+1) + ' incompleto. El ganador debe llegar a 5 y el rival quedar entre 0 y 4.');
    const {points,totals,doubles,finished,needsPenalties,winnerIndex} = summary(scores,mandatory);
    check(doubles || scores.length === 3, 'Con 3-0 no se disputa la pareja.');
    check(finished, 'La pareja se juega a 4. El rival debe quedar entre 0 y 3.');
    check(needsPenalties ? sides.includes(penalties) : penalties == null,
      needsPenalties ? 'Indicá quién ganó los penales.' : 'Solo hay penales si empatan en puntos y triángulos.');
    return {scores, points, totals, penalties: penalties ?? null, winner: needsPenalties ? penalties : sides[winnerIndex]};
  }

  function groupSizes(total){
    if(total<3)return [];
    const count=Math.ceil(total/8);
    return Array.from({length:count},(_,i)=>Math.floor(total/count)+(i<total%count?1:0));
  }

  // Repartir los libres entre las dos mitades de cada grupo. Las ramas
  // vacías completan la llave final y nunca generan una planilla.
  function drawSlots(teams,sizes){
    const slots=[];
    let offset=0;
    for(const n of sizes){
      const width=teams.length<=4?4:8;
      const free=new Set([1,5,3,7].slice(0,width-n));
      for(let i=0;i<width;i++)slots.push(free.has(i)?null:teams[offset++]);
    }
    return slots;
  }

  // El motor usa el ganador para armar las llaves. El marcador oficial conserva el 2–2.
  function bracket(teams, sheets) {
    const decisions = {};
    for (const [id, sheet] of Object.entries(sheets)) {
      if (!sheet.final) continue;
      const [a,b] = sheet.sides;
      decisions[id] = {a,b,score:sheet.final.winner === a ? [1,0] : [0,1]};
    }
    const sizes=groupSizes(teams.length);
    if(teams.length===2){
      const id='mx-k0-0';
      const [a,b]=teams.map(t=>t.id);
      const sheet=sheets[id];
      const final=sheet?.sides[0]===a && sheet.sides[1]===b ? sheet.final : null;
      const m={id,a,b,tableCount:4,label:'Final',sources:[{id:a},{id:b}],winner:final?.winner||null,
        score:final?.points||[null,null],totals:final?.totals,penalties:final?.penalties,resolved:!!final};
      return {groups:[],main:[],rep:[],knockout:[[m]],final:m,matches:[m],champion:m.winner};
    }
    const tree = engine.build(drawSlots(teams,sizes), decisions, 'tercera');
    const codes=new Map();
    tree.knockout[0].forEach((m,i)=>m.sources.forEach((src,j)=>{
      const code=(i+1)+(j?'P':'G');
      codes.set(src.matchId,code);
      src.code=code;
    }));
    tree.groups = sizes.map((count,i) => ({
      number:i+1, count, initial:tree.main[0].slice(i*4,i*4+4),
      winners:tree.main[1].slice(i*2,i*2+2), losers:tree.rep[0].slice(i*2,i*2+2),
      recovery:tree.rep[1].slice(i*2,i*2+2),
      codes:{g:[],p:[]}
    }));
    for (const g of tree.groups) {
      g.codes.g=g.winners.map(m=>codes.get(m.id));
      g.codes.p=g.recovery.map(m=>codes.get(m.id));
      for (const [key,label] of [['initial','Inicial'],['winners','Ganadores'],['losers','Perdedores'],['recovery','Clasificación']]) {
        g[key].forEach((m,i) => { m.tableCount=key==='recovery'?4:3; m.label = 'Grupo ' + g.number + ' · ' + label + ' ' + (i+1); });
      }
    }
    tree.knockout.forEach(round => round.forEach((m,i) => {
      const stage={1:'Final',2:'Semifinal',4:'Cuartos',8:'Octavos'}[round.length] || 'Llave de '+(round.length*2)+' · Cruce';
      m.tableCount=4;
      m.label = stage + (round.length===1?'':' '+(i+1));
    }));
    for (const m of tree.matches) {
      const final = sheets[m.id]?.final;
      m.score = !m.bye && m.winner ? final.points : [null,null];
      m.totals = !m.bye && m.winner ? final.totals : null;
      m.penalties = !m.bye && m.winner && final.penalties;
    }
    tree.matches=tree.matches.filter(m=>!(m.bye && !m.winner));
    delete tree.clean;
    return tree;
  }
  // Al cambiar un ganador, el motor ignora los resultados cuyos rivales ya
  // no coinciden. Así se propaga el cambio por las dos llaves y la fase final.
  function impact(event,id,result) {
    const previous=event.sheets[id];
    if(previous.final.winner===result.winner)return [];
    const before=bracket(event.teams,event.sheets);
    const after=bracket(event.teams,{...event.sheets,[id]:{...previous,final:result}});
    const changes=[];
    const original=new Map(before.matches.map(m=>[m.id,m]));
    after.matches.forEach(match=>{
      const old=original.get(match.id);
      if(!old || old.bye || match.bye)return;
      if(old.a===match.a && old.b===match.b)return;
      changes.push({
        id:match.id,label:match.label,before:[old.a,old.b],after:[match.a,match.b],
        version:event.sheets[match.id]?.version??0
      });
    });
    return changes;
  }
  // La última validación de origen determina cuándo se conocieron ambos rivales.
  function pendingMatches(tree,event){
    const ready=[],waiting=[],matches=new Map(tree.matches.map(m=>[m.id,m]));
    function sourceTime(source){
      const origin=matches.get(source.matchId);
      if(!origin)return 0;
      if(origin.bye)return Math.max(...origin.sources.map(sourceTime));
      const sheet=event.sheets[origin.id];
      return Date.parse(sheet?.winnerChangedAt||sheet?.validatedAt)||0;
    }
    for(const m of tree.matches){
      if(m.bye || m.winner || m.resolved || (!m.a && !m.b))continue;
      if(!m.a || !m.b){
        const source=m.sources[m.a?1:0];
        waiting.push({match:m,source:matches.get(source.matchId),outcome:source.outcome});
        continue;
      }
      if(event.startedAt?.[m.id] || event.mesas?.[m.id]?.filter(Boolean).length===m.tableCount ||
        event.sheets[m.id]?.scores?.some(pair=>pair.some(n=>n>0)))continue;
      ready.push({match:m,at:Math.max(...m.sources.map(sourceTime))});
    }
    ready.sort((a,b)=>b.at-a.at);
    return {ready,waiting};
  }
  // Las planillas cerradas con la regla anterior mantienen su modalidad al corregirlas.
  function requiresPair(match,sheet){
    return match.tableCount===4 && sheet?.final?.scores.length!==3;
  }
  const zones=['amba-sur','oeste-norte'];
  function zonePools(teams){
    const pools=zones.map(zone=>teams.filter(t=>t.zone===zone));
    const missing=teams.filter(t=>!zones.includes(t.zone));
    check(!missing.length,'Falta asignar zona en Inscripciones a '+missing.map(t=>t.nombre).join(', ')+'.');
    check(pools[0].length===pools[1].length,'Zonas desbalanceadas. AMBA y SUR: '+pools[0].length+' · OESTE y NORTE: '+pools[1].length+'. Revisá las inscripciones.');
    return pools;
  }

  // Los lugares libres usan las mismas posiciones que el motor de la grilla.
  function zoneLayout(total){
    if(total===2)return [[[0,1]]];
    let index=0,freeZone=0;
    const sizes=groupSizes(total);
    const slots=drawSlots(Array.from({length:total},(_,i)=>i+1),sizes);
    return sizes.map(()=>{
      const rows=[];
      for(let i=0;i<(total<=4?2:4);i++){
        const first=slots[index++],second=slots[index++];
        if(first && second)rows.push([first-1,second-1]);
        else if(first || second){
          const row=[null,null];
          row[freeZone++%2]=(first||second)-1;
          rows.push(row);
        }
      }
      return rows;
    });
  }

  function drawZones(teams){
    const pools=zonePools(teams);
    for(const pool of pools)for(let i=pool.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [pool[i],pool[j]]=[pool[j],pool[i]];
    }
    const order=[];
    for(const row of zoneLayout(teams.length).flat())row.forEach((pos,side)=>{
      if(pos!==null)order[pos]=pools[side].pop().id;
    });
    return order;
  }

  function checkZones(entries,order){
    zonePools(entries);
    const byId=new Map(entries.map(e=>[e.id,e.zone]));
    check(Array.isArray(order) && order.length===entries.length && new Set(order).size===entries.length,'Orden de sorteo inválido.');
    for(const row of zoneLayout(entries.length).flat())row.forEach((pos,side)=>{
      if(pos!==null)check(byId.get(order[pos])===zones[side],'El sorteo no respeta las zonas. Revisá las inscripciones.',409);
    });
  }
  return {zonePools,zoneLayout,drawZones,checkZones,requiresPair,pendingMatches,check,lineup,formation,race,summary,result,groupSizes,bracket,impact};
});
