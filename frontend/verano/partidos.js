(() => {
  'use strict';
  const $=selector=>document.querySelector(selector);
  const roots=[$('#planilla-root-left'),$('#planilla-root-right')];
  const picker=$('#match'), form=$('#sheet'), penalty=$('#penalty');
  let data, matches, match, sheet, teams, locked, dirty=false, busy=false, editing=false;
  let selected=new URLSearchParams(location.search).get('cruce');
  const pairInputs=[];
  const names=()=>teams.map(t=>t.nombre);
  const positionName=i=>i<3?'Individual '+(i+1):'Pareja '+(i-2);
  const sides=()=>teams.map(t=>t.id);
  const note=text=>{ $('#error').textContent=text; };
  const canLeave=()=>!busy && (!dirty || confirm('Hay cambios sin guardar. ¿Descartarlos?'));
  const host=window.frameElement?.id==='sheetFrame' ? window.frameElement : null;
  const fixedMatch=host?.dataset.match;
  if(host){
    selected=fixedMatch || null;
    document.body.classList.add('in-grilla');
    new ResizeObserver(()=>{
      if(!form.hidden)host.dispatchEvent(new CustomEvent('sheet-height',{detail:$('#verano').getBoundingClientRect().bottom+scrollY}));
    }).observe($('#verano'));
    window.canCloseSheet=()=>{
      if(!canLeave())return false;
      dirty=false;
      return true;
    };
    document.addEventListener('keydown',event=>{
      if(event.key==='Escape' && !document.querySelector('dialog[open]')){
        event.preventDefault();
        host.dispatchEvent(new Event('sheet-close'));
      }
    });
  }

  function photoButton(select,team) {
    const button=document.createElement('button');
    button.type='button';button.className='face';
    const image=new Image();
    image.alt='';button.append(image);
    function change() {
      const player=team.players.find(p=>p.id===select.value);
      button.hidden=!player?.fotoUrl;
      if(button.hidden)return;
      image.src=window.APP_CONFIG.API_BASE_URL+player.fotoUrl;
      button.setAttribute('aria-label','Ver foto de '+player.nombre);
      button.onclick=()=>{
        $('#photo h2').textContent=player.nombre;
        $('#photo img').src=image.src;
        $('#photo').showModal();
      };
    }
    image.onerror=()=>{button.hidden=true;};
    select.onchange=change;change();
    return button;
  }

  function renderSide(team,side) {
    const root=roots[side];
    root.replaceChildren($('#side').content.cloneNode(true));
    root.querySelector('.title').textContent=team.nombre.toUpperCase();
    for(let i=0;i<5;i++) {
      const row=document.createElement('div');
      row.className='row';
      const badge=document.createElement('span');
      badge.className='badge';badge.textContent=i<3?i+1:i-2;
      const slot=document.createElement('div');
      slot.className='slot';
      const position=positionName(i);
      const player=document.createElement('select');
      player.setAttribute('aria-label',team.nombre+' · '+position);
      player.add(new Option('Elegir jugador',''));
      const stored=sheet.lineups?.[side][i];
      team.players.forEach(p=>player.add(new Option(p.nombre,p.id)));
      if(stored && !team.players.some(p=>p.id===stored)){
        player.add(new Option(sheet.names[side][i]+(locked?'':' (baja)'),stored));
      }
      player.value=stored || '';
      player.disabled=locked;
      if(editing){
        player.dataset.prior=player.value;
        player.addEventListener('change',()=>{
          const fields=Array.from(root.querySelectorAll('.slot select'));
          const other=player.value && fields.find(field=>field!==player && field.value===player.value);
          if(other){
            other.value=player.dataset.prior;
            other.dataset.prior=other.value;
            other.onchange();
          }
          player.dataset.prior=player.value;
        });
      }
      slot.append(player,photoButton(player,team));
      const cell=document.createElement('div');
      cell.className='pts-edit';
      if(i<4) {
        const points=document.createElement('select');
        points.className='pts-select';
        points.setAttribute('aria-label',team.nombre+' · Triángulos '+(i===3?'pareja':position));
        points.add(new Option('–',''));
        for(let n=0;n<=(i===3?4:5);n++)points.add(new Option(n,n));
        points.value=sheet.scores?.[i]?.[side]??'';
        points.disabled=locked;
        if(i===3)pairInputs[side]=points;
        cell.append(points);
      }
      row.append(badge,slot,cell);
      root.querySelector(i<3?'.singles':'.doubles').append(row);
    }
  }

  const mandatory=()=>Verano.requiresPair(match,sheet);
  function values() {
    const players=roots.map(root=>Array.from(root.querySelectorAll('.slot select'),s=>s.value));
    const scores=[0,1,2,3].map(i=>roots.map(root=>{
      const v=root.querySelectorAll('.pts-select')[i].value;
      return v===''?null:Number(v);
    }));
    if(!Verano.summary(scores,mandatory()).doubles)scores.pop();
    return {drawEpoch:data.drawEpoch,players,scores,penalties:penalty.value || null,sides:sides(),id:match.id,version:sheet.version ?? data.cleared?.[match.id] ?? 0};
  }

  function calculate() {
    const {players,scores}=values();
    const state=Verano.summary(scores,mandatory());
    roots.forEach((root,s)=>{
      root.querySelectorAll('.slot select').forEach(sel=>{
        for(const o of sel.options){
          const index=players[s].indexOf(o.value);
          const swap=editing && o.value && index>=0 && o.value!==sel.value && sel.value &&
            teams[s].players.some(p=>p.id===sel.value);
          o.disabled=!!o.value && o.value!==sel.value && players.flat().includes(o.value) && !swap;
          if(editing && o.value){
            o.dataset.name??=o.text;
            o.text=swap?o.dataset.name+' · Intercambiar con '+positionName(index):o.dataset.name;
          }
        }
      });
      const inputs=root.querySelectorAll('.pts-select');
      if(!state.doubles)pairInputs[s].value='';
      pairInputs[s].disabled=locked || !state.doubles;
      inputs.forEach((input,i)=>{
        const row=scores[i];
        const goal=i===3?4:5;
        const complete=row && Verano.race(row,goal);
        input.parentElement.classList.toggle('won',!!complete && row[s]===goal);
        input.parentElement.classList.toggle('invalid',!!row && row.every(v=>v===goal));
      });
      root.querySelector('.total-box input').value=scores.reduce((sum,row)=>sum+(row[s]??0),0);
      root.querySelector('.wins-box').textContent=state.points[s];
    });
    const confirmed=locked && sheet.final;
    const needsPenalties=confirmed ? !!confirmed.penalties : state.needsPenalties;
    $('#penalties').hidden=!needsPenalties;
    if(!needsPenalties)penalty.value='';
    const winner=confirmed ? confirmed.winner : needsPenalties ? penalty.value : sides()[state.winnerIndex];
    let text='Se juegan los tres individuales. La pareja se habilita con 2-1.';
    if(state.doubles)text=mandatory()?'Se juegan los cuatro partidos en simultáneo. Pareja a 4 triángulos.':'Se juega la pareja a 4 triángulos.';
    if(needsPenalties)text='2–2 en puntos y '+state.totals.join('–')+' en triángulos. Elegí al ganador por penales.';
    if(winner)text=(editing?'Corrección · ':sheet.final?'Validado · ':'')+
      outcome(confirmed || {...state,winner,penalties:penalty.value})+(!state.doubles?' · No hace falta cargar la pareja':'');
    $('#progress').textContent=text;
    $('#progress').classList.toggle('done',!!sheet.final && !editing);
  }

  const teamName=id=>data.teams.find(t=>t.id===id)?.nombre || 'Por definir';
  const matchup=ids=>ids.map(teamName).join(' vs. ');
  function outcome(result) {
    const tied=result.points[0]===result.points[1];
    const totals=tied?' · Triángulos '+result.totals.join('–'):'';
    const reason=result.penalties?' por penales':tied?' por triángulos':'';
    return result.points.join('–')+totals+' · Gana '+teamName(result.winner)+reason;
  }
  function describe(result) {
    const games=result.scores.map(row=>row.join('–')).join(', ');
    return games+' · '+outcome(result);
  }
  function appendText(container,tag,text,style=''){
    const element=document.createElement(tag);
    element.textContent=text;
    element.className=style;
    container.append(element);
    return element;
  }
  function showPlayers(container,previous,next){
    next.lineups.forEach((ids,s)=>ids.forEach((id,i)=>{
      if(id===previous.lineups[s][i])return;
      const before=previous.names[s][i] || 'Sin asignar',after=next.names[s][i];
      const names=before===after?before+' (#'+previous.lineups[s][i]+') → '+after+' (#'+id+')':before+' → '+after;
      appendText(container,'p',teamName(previous.sides[s])+' · '+positionName(i)+' · '+names,'player-change');
    }));
  }
  function renderHistory(){
    const panel=$('#history'), list=panel.querySelector('div');
    panel.hidden=true;panel.open=false;list.replaceChildren();
    if(data.actor!=='admin')return;
    const entries=(data.history||[]).filter(item=>item.id===match.id || item.archived.some(a=>a.id===match.id));
    if(!entries.length)return;
    panel.hidden=false;
    panel.querySelector('summary').textContent='Historial de correcciones ('+entries.length+')';
    const labels=new Map(Verano.bracket(data.teams,data.sheets).matches.map(m=>[m.id,m.label]));
    for(const item of entries.reverse()){
      const article=document.createElement('article');
      list.append(article);
      const when=new Date(item.at).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'});
      appendText(article,'small',when+' · Comisión · '+labels.get(item.id));
      appendText(article,'p',matchup(item.previous.sides));
      showPlayers(article,item.previous,item.corrected);
      appendText(article,'p','Antes · '+describe(item.previous.final));
      appendText(article,'p','Después · '+describe(item.corrected.final));
      for(const saved of item.archived){
        const old=saved.sheet;
        const result=old.final?describe(old.final):'Borrador · '+old.scores.map(pair=>pair.map(v=>v??'·').join('–')).join(', ');
        appendText(article,'p','Archivado · '+labels.get(saved.id)+' · '+matchup(old.sides)+' · '+result);
      }
    }
  }
  function showChanges(changes,formation){
    const impact=$('#impact');
    showPlayers(impact,sheet,formation);
    appendText(impact,'p','Antes · '+describe(sheet.final));
    if(!changes.length){
      appendText(impact,'p','Se conserva el resto de la grilla.');
      return;
    }
    const stored=changes.filter(c=>c.version).length;
    if(stored)appendText(impact,'p','Las planillas señaladas se quitarán de la grilla y se conservarán en el historial.','warning');
    appendText(impact,'strong','Cruces que cambian ('+changes.length+')');
    const list=document.createElement('ul');
    impact.append(list);
    for(const c of changes){
      const prior=data.sheets[c.id];
      const li=appendText(list,'li',c.label);
      appendText(li,'span',matchup(c.before)+' → '+matchup(c.after));
      if(prior)appendText(li,'span',prior.final?'Se archiva el resultado '+prior.final.points.join('–'):'Se archiva el borrador','warning');
    }
  }

  function render(correct=false) {
    match=matches.find(m=>m.id===selected);
    sheet=data.sheets[match.id] || {};
    teams=[match.a,match.b].map(id=>data.teams.find(t=>t.id===id));
    editing=correct && data.actor==='admin' && !!sheet.final;
    locked=data.actor!=='admin'||(!!sheet.final && !editing);
    $('#info').classList.toggle('editing',editing);
    $('#info').textContent=[window.demoLabel, match.label, editing?'Elegí otro jugador o intercambiá posiciones. Los tanteos quedan en su partido.':sheet.final?'Resultado en la grilla':locked?'Solo lectura':sheet.version?'Borrador guardado':'Carga de la Comisión'].filter(Boolean).join(' · ');
    $('#penalty').replaceChildren(new Option('Elegir equipo',''),...teams.map(t=>new Option(t.nombre,t.id)));
    penalty.value=sheet.penalties || '';
    penalty.disabled=locked;
    teams.forEach(renderSide);
    $('.validate-cta').hidden=locked;
    $('#review').hidden=editing || !sheet.final || data.actor!=='admin';
    $('#save').hidden=editing;
    $('#cancelEdit').hidden=!editing;
    $('#validate').textContent=editing?'REVISAR CORRECCIÓN':'VALIDAR PLANILLA';
    renderHistory();
    form.hidden=false;dirty=false;note('');calculate();
  }

  function show(response){
    data=response;
    if(!data.teams.length){
      $('#info').textContent='Primero creá la grilla con los equipos inscriptos.';
      return;
    }
    matches=Verano.bracket(data.teams,data.sheets).matches.filter(m=>m.a&&m.b);
    if(fixedMatch){
      if(!matches.some(m=>m.id===fixedMatch)){
        form.hidden=true;
        $('#info').textContent='El cruce ya no está disponible. Cerrá la planilla y actualizá la grilla.';
        return;
      }
      render();
      return;
    }
    const label=id=>data.teams.find(t=>t.id===id).nombre;
    picker.replaceChildren();
    for(const status of ['En juego','Por jugar','Validados']){
      const group=document.createElement('optgroup');group.label=status;
      for(const m of matches){
        const sheet=data.sheets[m.id];
        if((sheet?.final?'Validados':sheet?'En juego':'Por jugar')!==status)continue;
        const score=sheet?.final?' · '+outcome(sheet.final):'';
        group.append(new Option(m.label+' · '+label(m.a)+' vs. '+label(m.b)+score,m.id));
      }
      if(group.children.length)picker.append(group);
    }
    if(!matches.some(m=>m.id===selected)){
      const own=matches.find(m=>!m.winner && (m.a===data.actor || m.b===data.actor));
      selected=own?.id || picker.value;
    }
    picker.value=selected;$('.match-picker').hidden=false;
    render();
  }

  async function load(action){
    busy=true;form.inert=true;picker.disabled=true;
    try{
      const response=await veranoApi(action);
      if(host && action){
        dirty=false;
        host.dispatchEvent(new CustomEvent('sheet-saved',{detail:{response,id:action.id,type:action.type}}));
        return;
      }
      show(response);
    } catch(e){
      if(!form.hidden)note(e.message);
      else $('#info').textContent=e.message;
    } finally { busy=false;form.inert=false;picker.disabled=false; }
  }
  function submit(type){
    if(locked||busy)return;
    try{
      const request={type,...values()};
      if(!mandatory() && Verano.summary(request.scores).points.includes(3)){
        request.players=request.players.map(ids=>ids.slice(3).every(Boolean)?ids:ids.slice(0,3));
      }
      const formation=Verano.formation(request.players,teams,editing?sheet:undefined,request.scores,mandatory());
      if(type==='save')return load(request);
      const result=Verano.result(request.scores,request.penalties,sides(),mandatory());
      const dialog=$('#confirm');
      $('#impact').replaceChildren();
      $('#confirmTitle').textContent=editing?'Revisar corrección':'Validar planilla';
      $('#confirm [value=ok]').textContent=editing?'Confirmar corrección':'Confirmar y pasar a la grilla';
      if(editing){
        Verano.check(JSON.stringify(request.players)!==JSON.stringify(sheet.lineups) ||
          JSON.stringify(request.scores)!==JSON.stringify(sheet.scores) || result.penalties!==sheet.penalties,
          'Modificá la formación o el resultado antes de confirmar.');
        request.confirmChanges=Verano.impact(data,match.id,result);
        dialog.querySelector('p').textContent='Nuevo resultado · '+describe(result);
        showChanges(request.confirmChanges,formation);
      }else{
        dialog.querySelector('p').textContent=names().join(' vs. ')+' · '+outcome(result)+'. Al confirmar, se cierra la planilla y se actualizan los cruces.';
      }
      dialog.returnValue='';
      dialog.onclose=()=>{if(dialog.returnValue==='ok')load(request);};
      dialog.showModal();
      dialog.scrollTop=0;
    } catch(e){note(e.message);}
  }
  form.onchange=()=>{dirty=true;note('');$('#info').textContent=match.label+' · Cambios sin guardar';calculate();};
  form.onsubmit=e=>{e.preventDefault();submit(editing?'correct':'validate');};
  $('#correct').onclick=()=>render(true);
  $('#cancelEdit').onclick=()=>render();
  $('#photo button').onclick=()=>$('#photo').close();
  $('#save').onclick=()=>submit('save');
  picker.onchange=()=>{
    if(!canLeave()){picker.value=selected;return;}
    selected=picker.value;
    if(!host && !window.demoLabel)history.replaceState(null,'','?cruce='+encodeURIComponent(selected));
    render();
  };
  $('#refresh').onclick=()=>{if(canLeave())load();};
  window.addEventListener('pageshow',e=>{if(e.persisted&&!dirty)load();});
  window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
  load();
})();
