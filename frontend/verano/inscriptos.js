(function(root,factory) {
  if(typeof module==='object' && module.exports) module.exports=factory();
  else root.InscriptosVerano=factory();
})(globalThis,function(){
  'use strict';
  function requireValue(valid,message,status=422){
    if(!valid)throw Object.assign(new Error(message),{status});
  }
  function view(list,teams,draw){
    const allowed=draw?teams.filter(t=>draw.some(s=>s.id===t.id)):teams;
    const options=allowed.map(({id,nombre,captain,active})=>({id,nombre,captain:captain||'',active:active!==false}));
    return {version:list.version,entries:list.entries,options,drawn:!!draw};
  }
  function update(list,teams,draw,action){
    requireValue(action && typeof action==='object','Faltan los datos de inscripción.');
    const {type,id,version,paid}=action;
    requireValue(version===list.version,'Cambió la lista de inscriptos. Actualizá la página antes de continuar.',409);
    const index=list.entries.findIndex(t=>t.id===id);
    const prior=list.entries[index];
    if(type==='remove'){
      requireValue(prior,'La inscripción ya no existe.',409);
      requireValue(!draw,'La grilla ya está creada. No se pueden quitar equipos.',409);
      list.entries.splice(index,1);
    }else{
      requireValue(type==='add'||type==='edit','Acción desconocida.');
      if(type==='add'){
        requireValue(!prior,'Ese equipo ya está inscripto.',409);
        requireValue(!draw || draw.some(t=>t.id===id),'Este equipo no está en la grilla.',409);
      }else{
        requireValue(prior,'La inscripción ya no existe.',409);
      }
      const team=teams.find(t=>t.id===id);
      requireValue(team || prior,'Seleccioná un equipo de 3.ª División.');
      const captain=typeof action.captain==='string'?action.captain.trim().replace(/\s+/g,' '):'';
      const contact=typeof action.contact==='string'?action.contact.trim():'';
      requireValue(captain.length>=2 && captain.length<=100 && /\p{L}/u.test(captain),'Ingresá el nombre del capitán.');
      requireValue(contact.length<=32 && /^\+?[\d ()-]+$/.test(contact) && /^\d{7,15}$/.test(contact.replace(/\D/g,'')),
        'Ingresá un teléfono de 7 a 15 dígitos.');
      requireValue(typeof paid==='boolean' || paid==='deposit','Indicá el estado del pago.');
      requireValue(['amba-sur','oeste-norte'].includes(action.zone),'Elegí la zona del equipo.');
      const entry={zone:action.zone,id,nombre:team?.nombre||prior.nombre,captain,contact,paid:paid===true};
      if(paid==='deposit')entry.deposit50=true;
      if(prior)list.entries[index]=entry;
      else list.entries.push(entry);
    }
    list.version++;
  }
  function eligible(list,teams){
    const ids=new Set(list.entries.map(e=>e.id));
    return teams.filter(t=>ids.has(t.id));
  }
  return {view,update,eligible};
});
