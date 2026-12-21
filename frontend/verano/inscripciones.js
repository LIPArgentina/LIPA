(() => {
  'use strict';
  const $=selector=>document.querySelector(selector);
  const form=$('#form'),team=$('#team'),status=$('#status');
  const payment=entry=>entry.paid?'yes':entry.deposit50?'deposit':'no';
  const filters=[...document.querySelectorAll('#filters button')];
  const normalize=value=>value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  let data,editing=null,filter='all',busy=false,removing=null;
  function message(text,error=false){
    status.textContent=text;
    status.classList.toggle('error',error);
  }
  function lock(){
    const disabled=busy || !data || (!editing && team.options.length<2);
    for(const el of form.querySelectorAll('fieldset,input,select,button'))el.disabled=disabled;
    $('#cancelDraw').disabled=busy || !!editing;
    team.disabled=disabled || !!editing;
    $('#cancel').disabled=busy;
    for(const button of document.querySelectorAll('#rows button,#clubs button'))button.disabled=busy;
  }
  team.onchange=()=>{
    if(editing || !data)return;
    const club=data.options.find(option=>option.id===team.value);
    $('#captain').value=club?.captain||'';
    $('#contact').value='';
    $('#zone').value='';
    form.elements.paid.value='no';
    message('');
  };
  function showAvailable(clubs,full){
    const section=$('#available');
    section.hidden=!!editing || full || !clubs.length;
    if(!data.entries.length)section.open=true;
    $('#remaining').textContent='('+clubs.length+')';
    $('#clubs').replaceChildren();
    for(const club of clubs){
      const button=document.createElement('button');
      button.type='button';
      const name=document.createElement('strong');
      name.textContent=club.nombre+(club.active===false?' · Inactivo en Liga':'');
      const captain=document.createElement('span');
      captain.textContent=club.captain || 'Capitán a completar';
      button.append(name,captain);
      button.onclick=()=>{
        if(team.value!==club.id){
          team.value=club.id;
          team.dispatchEvent(new Event('change'));
        }
        $('#alta').scrollIntoView({block:'nearest'});
        $(club.captain?'#contact':'#captain').focus({preventScroll:true});
      };
      $('#clubs').append(button);
    }
  }
  function setup(){
    const clubs=data.options.filter(t=>!data.entries.some(e=>e.id===t.id));
    const full=!clubs.length;
    form.reset();
    team.replaceChildren(new Option(full?'Sin equipos disponibles':'Elegir equipo',''));
    for(const t of clubs)team.add(new Option(t.nombre+(t.active===false?' · Inactivo en Liga':''),t.id));
    showAvailable(clubs,full);
    if(editing){
      team.add(new Option(editing.nombre,editing.id));
      team.value=editing.id;
      $('#captain').value=editing.captain;
      $('#contact').value=editing.contact;
      $('#zone').value=editing.zone||'';
      form.elements.paid.value=payment(editing);
    }
    $('#title').textContent=editing?'Editar inscripción':data.drawn?'Grilla creada':'Inscribir equipo';
    $('#cancelDraw').hidden=!data.draw;
    const link=$('#drawLink');
    if(link)link.textContent=data.drawn?'Ver grilla →':'Sorteo y grilla →';
    $('#submit').textContent=editing?'Guardar cambios':'Inscribir equipo';
    $('#cancel').hidden=!editing;
    lock();
  }
  function edit(entry){
    editing=entry;
    message('');
    setup();
    render();
    $('#alta').scrollIntoView({block:'nearest'});
    $('#captain').focus({preventScroll:true});
  }
  function addRow(entry,index){
    const tr=$('#rows').insertRow();
    tr.classList.toggle('editing',entry===editing);
    for(const text of [String(index+1).padStart(2,'0'),entry.nombre,entry.captain,entry.contact,entry.zone==='amba-sur'?'AMBA y SUR':entry.zone==='oeste-norte'?'OESTE y NORTE':'Sin zona']){
      tr.insertCell().textContent=text;
    }
    const badge=document.createElement('span');
    badge.className='badge'+(entry.paid?' paid':entry.deposit50?' deposit':'');
    badge.textContent=entry.paid?'Pagado':entry.deposit50?'Seña 50 %':'Pendiente';
    tr.insertCell().append(badge);
    const box=document.createElement('div');
    box.className='actions';
    const change=document.createElement('button');
    change.textContent='Editar';
    change.setAttribute('aria-label','Editar '+entry.nombre);
    change.onclick=()=>edit(entry);
    box.append(change);
    if(!data.drawn){
      const remove=document.createElement('button');
      remove.className='danger';
      remove.setAttribute('aria-label','Quitar '+entry.nombre);
      remove.title='Quitar inscripción';
      remove.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg>';
      remove.onclick=()=>{
        removing=entry;
        $('#question').textContent='¿Querés quitar a '+entry.nombre+' de la lista de inscriptos?';
        $('#confirm').returnValue='';
        $('#confirm').showModal();
      };
      box.append(remove);
    }
    tr.insertCell().append(box);
  }
  function render(){
    if(!data)return;
    const n=data.entries.length;
    const south=data.entries.filter(e=>e.zone==='amba-sur').length;
    const north=data.entries.filter(e=>e.zone==='oeste-norte').length;
    $('#zoneCounts').textContent='AMBA y SUR: '+south+' · OESTE y NORTE: '+north+' · Sin zona: '+(n-south-north);
    $('#count').textContent=n+(n===1?' equipo':' equipos');
    const counts={all:n,yes:0,deposit:0,no:0};
    for(const entry of data.entries)counts[payment(entry)]++;
    for(const button of filters){
      button.setAttribute('aria-pressed',String(filter===button.dataset.filter));
      button.querySelector('b').textContent=counts[button.dataset.filter];
    }
    const query=normalize($('#search').value.trim());
    $('#rows').replaceChildren();
    data.entries.forEach((entry,index)=>{
      if(filter!=='all' && payment(entry)!==filter)return;
      if(normalize(entry.nombre+' '+entry.captain).includes(query))addRow(entry,index);
    });
    $('#empty').hidden=!!$('#rows').childElementCount;
    $('#empty').textContent=n?'No hay equipos que coincidan.':'Todavía no hay equipos inscriptos.';
    lock();
  }
  async function request(action){
    if(busy)return;
    busy=true;
    lock();
    message(action?'Guardando…':'');
    try{
      data=await window.veranoApi(action,'/inscripciones');
      editing=null;
      if(action && action.type!=='remove'){
        filter='all';
        $('#search').value='';
      }
      setup();
      render();
      if(action){
        const teamName=data.entries.find(t=>t.id===action.id)?.nombre;
        message(action.type==='remove'?'Inscripción eliminada.':teamName+(action.type==='add'?' quedó inscripto.':' · Cambios guardados.'));
      }
    }catch(error){
      message(error.message,true);
      if(!data)$('#empty').textContent='No se pudo cargar la lista.';
      status.scrollIntoView({block:'nearest'});
    }finally{
      busy=false;
      lock();
    }
  }
  const drawDialog=$('#drawDialog');
  $('#cancelDraw').onclick=()=>{
    if(!data.draw || busy)return;
    $('#drawTotals').textContent='Planillas validadas: '+data.draw.validated+' · Borradores: '+(data.draw.total-data.draw.validated);
    drawDialog.showModal();
  };
  drawDialog.oncancel=e=>{if(busy)e.preventDefault();};
  $('#confirmDrawCancel').onclick=async()=>{
    if(busy || !drawDialog.open)return;
    busy=true;
    drawDialog.inert=true;
    try{
      const {revision,drawEpoch}=data.draw;
      await window.veranoApi({type:'cancelDraw',confirm:true,revision,drawEpoch});
      location.reload();
    }catch(e){
      busy=false;
      drawDialog.inert=false;
      drawDialog.close();
      message(e.message+' Actualizá la página.',true);
      status.scrollIntoView({block:'center'});
    }
  };
  $('#confirm').onclose=()=>{
    if($('#confirm').returnValue==='remove' && removing)request({type:'remove',id:removing.id,version:data.version});
    removing=null;
  };
  $('#cancel').onclick=()=>{editing=null;setup();render();message('');};
  $('#search').oninput=render;
  filters.forEach(button=>button.onclick=()=>{filter=button.dataset.filter;render();});
  form.onsubmit=e=>{
    e.preventDefault();
    if(busy||!data)return;
    request({type:editing?'edit':'add',version:data.version,id:team.value,
      zone:$('#zone').value,captain:$('#captain').value.trim(),contact:$('#contact').value.trim(),paid:form.elements.paid.value==='deposit'?'deposit':form.elements.paid.value==='yes'});
  };
  request();
})();
