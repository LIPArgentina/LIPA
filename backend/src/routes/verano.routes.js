const express = require('express');
const {readOptionalUser} = require('../middleware/auth');
const tournament = require('../../../frontend/verano/torneo');
const registrations = require('../../../frontend/verano/inscriptos');
const {check,checkZones} = require('../../../frontend/verano/reglas');

async function catalog(client) {
  const {rows} = await client.query(`
    SELECT e.id::text AS team, e.display_name, e.slug_uid, e.captain, e.activo,
           j.id::text AS player, j.nombre, j.foto_path
    FROM equipos e
    LEFT JOIN jugador_equipos je ON je.equipo_id=e.id AND je.activo=true AND je.categoria=e.division
    LEFT JOIN jugadores j ON j.id=je.jugador_id
    WHERE e.division='tercera'
    ORDER BY e.display_name, e.id, j.nombre, j.id`);
  const teams = new Map();
  for (const row of rows) {
    if (!teams.has(row.team)) teams.set(row.team,{
      id:row.team,nombre:row.display_name,slug:row.slug_uid,captain:row.captain?.trim() || '',
      active:row.activo!==false,players:[]
    });
    const players=teams.get(row.team).players;
    if (row.player && !players.some(p=>p.id===row.player)) players.push({
      id:row.player,nombre:row.nombre,fotoUrl:row.foto_path?'/api/players-admin/photo/'+encodeURIComponent(row.foto_path):''
    });
  }
  return [...teams.values()];
}

module.exports = function veranoRoutes(pool = require('../../db')) {
  const router=express.Router();
  const key='verano-tercera';
  const listKey=key+':inscripciones';
  let initialized=false;
  async function loadList(client,lock){
    const empty={version:0,entries:[]};
    if(lock){
      // El alta de la grilla y los cambios de inscripción toman el mismo bloqueo.
      await client.query('INSERT INTO verano_equipos(torneo,datos) VALUES($1,$2::jsonb) ON CONFLICT (torneo) DO NOTHING',[listKey,JSON.stringify(empty)]);
    }
    const {rows}=await client.query('SELECT datos FROM verano_equipos WHERE torneo=$1'+(lock?' FOR UPDATE':''),[listKey]);
    return rows[0]?.datos||empty;
  }
  async function handle(req,res) {
    res.set('Cache-Control','no-store');
    let client;
    try {
      const user=readOptionalUser(req);
      const signup=req.route.path==='/inscripciones';
      check(user,'Iniciá sesión en LIPA.',401);
      const organizer=user.role==='torneo' && user.slug==='5-de-verano' && !!user.torneoOrganizadorId;
      const manages=user.role==='admin' || organizer;
      check(!signup || manages,'Inscripciones reservadas a la Comisión.',403);
      check(manages || user.role==='team','Acceso reservado a equipos y Comisión.',403);
      check(req.method==='GET' || manages,'Solo la Comisión puede editar la planilla.',403);
      client=await pool.connect();
      if(organizer){
        const {rows}=await client.query(
          'SELECT must_change_password FROM torneo_organizadores WHERE id=$1 AND slug=$2 AND activo=true',
          [user.torneoOrganizadorId,'5-de-verano']
        );
        check(rows.length===1,'El organizador de 5 de VERANO no está habilitado.',403);
        if(rows[0].must_change_password && user.impersonatedBy!=='admin'){
          return res.status(403).json({mustChangePassword:true,error:'Actualizá la contraseña de 5 de VERANO para continuar.'});
        }
      }
      if(!initialized) {
        await client.query(`CREATE TABLE IF NOT EXISTS verano_equipos (
          torneo text PRIMARY KEY, datos jsonb NOT NULL, actualizado timestamptz NOT NULL DEFAULT now()
        )`);
        initialized=true;
      }
      const write=req.method==='POST';
      await client.query('BEGIN');
      const creating=write && !signup && req.body?.type==='create';
      const cancelling=write && !signup && req.body?.type==='cancelDraw';
      let list;
      if(signup || creating || cancelling)list=await loadList(client,write);
      const {rows}=await client.query('SELECT datos FROM verano_equipos WHERE torneo=$1'+(write?' FOR UPDATE':''),[key]);
      let event=rows[0]?.datos;
      const teams=await catalog(client);
      if(signup){
        if(write){
          registrations.update(list,teams,event?.teams,req.body);
          await client.query('UPDATE verano_equipos SET datos=$2::jsonb, actualizado=now() WHERE torneo=$1',[listKey,JSON.stringify(list)]);
        }
        const response=registrations.view(list,teams,event?.teams);
        if(event)response.draw={revision:event.revision??0,drawEpoch:event.drawEpoch??0,
          validated:Object.values(event.sheets).filter(s=>s.final).length,total:Object.keys(event.sheets).length};
        await client.query('COMMIT');
        return res.json(response);
      }
      // «admin» es el permiso interno de la planilla, el rol de la sesión se conserva.
      const actor=manages?'admin':teams.find(t=>t.active && t.id===String(user.teamId)&&t.slug===user.slug)?.id;
      check(actor && (actor==='admin'||event?.teams.some(t=>t.id===actor)),'Este equipo no participa del torneo.',403);
      let enabledTables=null;
      if(manages && (event || creating)){
        const settings=await client.query(
          "SELECT mesas_habilitadas FROM torneo_organizadores WHERE slug='5-de-verano'"+
          (write && req.body?.type==='mesa'?' FOR UPDATE':'')
        );
        enabledTables=settings.rows[0]?.mesas_habilitadas??null;
      }
      if(write) {
        const action=req.body || {};
        // Ambos cambios de sorteo toman primero el bloqueo de inscripciones.
        check((action.drawEpoch??0)===((creating?list:event)?.drawEpoch??0),
          'Cambió el sorteo. Actualizá la página.',409);
        if(cancelling){
          check(actor==='admin','Solo la Comisión puede cancelar el sorteo.',403);
          check(event && Array.isArray(list.entries) && list.entries.length>0,
            'No hay un sorteo con inscripciones para cancelar.',409);
          check(action.confirm===true,'Confirmá la cancelación del sorteo.');
          check(action.revision===(event.revision??0),'La grilla cambió. Revisala antes de cancelar el sorteo.',409);
          list.version++;
          list.drawEpoch=(event.drawEpoch??0)+1;
          await client.query('UPDATE verano_equipos SET datos=$2::jsonb, actualizado=now() WHERE torneo=$1',[listKey,JSON.stringify(list)]);
          await client.query('DELETE FROM verano_equipos WHERE torneo=$1',[key]);
          event=null;
        }else if (action.type==='create') {
          check(actor==='admin','Solo la Comisión puede crear la grilla.',403);
          check(!event,'Ya existe una grilla de verano.',409);
          const eligible=registrations.eligible(list,teams);
          check(eligible.length===list.entries.length && action.order?.length===eligible.length,
            'La lista de inscriptos cambió. Revisá el sorteo.',409);
          checkZones(list.entries,action.order);
          event=tournament.create(action.order,eligible);
          event.drawEpoch=list.drawEpoch??0;
          await client.query('INSERT INTO verano_equipos(torneo,datos) VALUES($1,$2::jsonb)',[key,JSON.stringify(event)]);
        } else {
          check(event,'Primero creá la grilla.',409);
          tournament.update(event,teams,actor,action,enabledTables);
          await client.query('UPDATE verano_equipos SET datos=$2::jsonb, actualizado=now() WHERE torneo=$1',[key,JSON.stringify(event)]);
        }
      }
      if(!event && !list)list=await loadList(client,false);
      const response=tournament.view(event,event?teams:registrations.eligible(list,teams),actor);
      if(manages)response.drawEpoch=(event||list).drawEpoch??0;
      if(manages && event)response.enabledTables=enabledTables;
      if(!event){
        response.registered=list.entries.length;
        const zones=new Map(list.entries.map(e=>[e.id,e.zone]));
        for(const team of response.catalog)team.zone=zones.get(team.id)??null;
      }
      await client.query('COMMIT');
      return res.json(response);
    } catch(err) {
      if(client) await client.query('ROLLBACK').catch(()=>{});
      if(err.code==='23505')return res.status(409).json({error:'Ya existe una grilla. Actualizá la página.'});
      if(!err.status)console.error('Verano',err.message);
      return res.status(err.status||500).json({error:err.status?err.message:'No se pudo procesar el torneo de verano.'});
    } finally {client?.release();}
  }
  router.get('/',handle);
  router.post('/',handle);
  router.get('/inscripciones',handle);
  router.post('/inscripciones',handle);
  return router;
};
