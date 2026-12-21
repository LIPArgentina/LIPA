(() => {
  'use strict';
  const $=s=>document.querySelector(s);
  const viewer=false,category='tercera',dimensions=[];
  let data,state,view='double',fitBoards=false,zoom=1,loading=false;
  const dialog=$('#sheetDialog');
  let frame,origin,noticeTimer,requestVersion=0;

  function openSheet(match,side=0){
    if(!state || dialog.open || savingTable)return;
    requestVersion++;
    $('#notice').hidden=true;
    origin={
      id:match?.id,side,
      x:window.scrollX,y:window.scrollY,
      boards:[...document.querySelectorAll('.board-scroll')].map(el=>[el,el.scrollLeft,el.scrollTop])
    };
    $('#sheetTitle').textContent=match?.label || 'Partidos en juego';
    dialog.style.removeProperty('--sheet-height');
    frame=document.createElement('iframe');
    frame.id='sheetFrame';
    frame.title='Planilla del cruce';
    frame.dataset.match=match?.id || '';
    frame.addEventListener('sheet-close',()=>closeSheet());
    frame.addEventListener('sheet-saved',e=>closeSheet(e.detail));
    frame.addEventListener('sheet-height',e=>{
      dialog.style.setProperty('--sheet-height',Math.ceil(e.detail+$('.sheet-head').offsetHeight+22)+'px');
    });
    frame.src='./partidos.html'+(match?'?cruce='+encodeURIComponent(match.id):'');
    dialog.append(frame);
    dialog.showModal();
  }
  function closeSheet(saved){
    if(!dialog.open)return;
    if(!saved && frame.contentWindow.canCloseSheet && !frame.contentWindow.canCloseSheet())return;
    dialog.close();
    frame.remove();
    frame=null;
    if(saved){
      data=saved.response;
      offset=(data.serverTime||Date.now())-Date.now();
      render();
      const result=data.sheets[saved.id].final;
      const label=state.matches.find(m=>m.id===saved.id).label;
      const notice=$('#notice');
      const action=saved.type==='correct'?'Corregido ':'Validado ';
      notice.textContent=label+' · '+(result?action+result.points.join('–')+(result.penalties?' por penales':result.points[0]===result.points[1]?' · Triángulos '+result.totals.join('–'):''):'Borrador guardado');
      notice.hidden=false;
      clearTimeout(noticeTimer);
      noticeTimer=setTimeout(()=>{notice.hidden=true;},3500);
    }
    const button=origin.id ? $('[data-match-id="'+origin.id+'"] [data-side="'+origin.side+'"]') : $('#openMatches');
    button?.focus({preventScroll:true});
    for(const [el,x,y] of origin.boards)el.scrollTo(x,y);
    window.scrollTo(origin.x,origin.y);
    origin=null;
  }
  const queue=$('#queue'),queueStatus=$('#queueStatus');
  let queueTimer;
  function renderQueue(){
    const names=new Map(data.teams.map(t=>[t.id,t.nombre]));
    const {ready,waiting}=Verano.pendingMatches(state,data);
    const list=$('#readyList'),pending=$('#waitingList');
    const first=list.firstElementChild?.dataset.cruce;
    $('#readyTitle').textContent='Listos para asignar mesa ('+ready.length+')';
    $('#waitingTitle').textContent='En espera de rival ('+waiting.length+')';
    list.textContent=ready.length?'':'No hay cruces listos para asignar.';
    pending.textContent=waiting.length?'':'Ningún equipo espera rival.';
    function row(m,title,detail){
      const item=document.createElement('article'),text=document.createElement('div');
      const titleEl=document.createElement('strong'),sub=document.createElement('small');
      titleEl.textContent=title;
      sub.textContent=detail;
      item.dataset.cruce=m.id;
      text.append(titleEl,sub);
      item.append(text);
      return item;
    }
    for(const {match:m} of ready){
      const item=row(m,names.get(m.a)+' vs. '+names.get(m.b),m.label);
      const fields=document.createElement('div');
      fields.className='match-call'+(m.tableCount===4?' four':'');
      for(let i=0;i<m.tableCount;i++)fields.append(tableSelect(m,i));
      item.append(fields);
      list.append(item);
    }
    for(const {match:m,source,outcome} of waiting){
      const rival=source?' · Espera '+(outcome==='loser'?'al perdedor':'al ganador')+' de '+source.label:'';
      pending.append(row(m,names.get(m.a||m.b),m.label+rival));
    }
    if(first && ready[0]?.match.id!==first && ready.some(r=>r.match.id===first))queue.scrollTop=0;
  }
  function openQueue(){
    if(!state || savingTable || queue.open)return;
    queueStatus.textContent='Los cruces más recientes aparecen primero.';
    renderQueue();
    queue.showModal();
    queue.scrollTop=0;
    load();
    queueTimer=setInterval(()=>{if(!document.hidden)load();},5000);
  }
  queue.onclose=()=>{clearInterval(queueTimer);$('#readyList').replaceChildren();};
  $('#openMatches').onclick=openQueue;
  $('#closeSheet').onclick=()=>closeSheet();
  dialog.oncancel=e=>{e.preventDefault();closeSheet();};
  new ResizeObserver(()=>document.documentElement.style.setProperty('--tournament-header-height',$('.topbar').offsetHeight+'px')).observe($('.topbar'));

  function photo(){
    const img=new Image();img.alt='';img.src=$('.brand img').src;return img;
  }
  let savingTable=false;
  function tableSelect(match,slot){
    const current=data.mesas?.[match.id]?.[slot];
    const code=t=>t?t.piso+'-'+t.mesa:'';
    const label=t=>t.mesa+' '+t.piso;
    const select=document.createElement('select');
    select.className='match-table';
    select.setAttribute('aria-label',(slot===3?'Mesa de la pareja':'Mesa del individual '+(slot+1))+' de '+match.label);
    select.title=select.getAttribute('aria-label')+(current?' · Mesa '+current.mesa+' '+current.piso:'');
    select.add(new Option(current?'Liberar':slot===3?'Pareja':'—',''));
    if(current)select.classList.add('assigned');
    if(!match.a || !match.b || match.winner || match.bye || data.actor!=='admin'){
      if(current)select.add(new Option(label(current),code(current),true,true));
      select.disabled=true;
      return select;
    }
    const occupied=new Set(Object.values(data.mesas||{}).flat().filter(Boolean).map(code));
    for(const [piso,numbers] of Object.entries(LipaMesas.pisos)){
      const group=document.createElement('optgroup');
      group.label=piso==='arriba'?'Arriba':'Abajo';
      for(const mesa of numbers){
        const key=code({mesa,piso});
        if(key!==code(current) && (occupied.has(key) || (data.enabledTables && !data.enabledTables.includes(key))))continue;
        group.append(new Option(label({mesa,piso}),key));
      }
      if(group.children.length)select.append(group);
    }
    select.value=code(current);
    select.disabled=savingTable;
    select.onchange=async()=>{
      const [piso,n]=select.value.split('-');
      savingTable=true;
      requestVersion++;
      const status=queue.open?queueStatus:$('#status');
      status.textContent='Guardando mesa…';
      document.querySelectorAll('select.match-table').forEach(el=>el.disabled=true);
      let error;
      try{
        data=await veranoApi({type:'mesa',drawEpoch:data.drawEpoch,resetRevision:data.resetRevision,slot,id:match.id,sides:[match.a,match.b],
          previous:code(current),piso:piso||null,mesa:n?Number(n):null});
      }catch(e){
        error=e.message;
        try{data=await veranoApi();}catch{error+=' No se pudo actualizar la grilla.';}
      }finally{savingTable=false;}
      if(!error)offset=(data.serverTime||Date.now())-Date.now();
      render();
      const next=state.matches.find(m=>m.id===match.id);
      if(!next || next.winner || next.a!==match.a || next.b!==match.b){

        status.textContent='Cambió el cruce. Revisá la grilla.';
        return;
      }

      status.textContent=error || ((slot===3?'Pareja':'Individual '+(slot+1))+(n?' · Mesa asignada.':' · Mesa liberada.'));
      if(queue.open){
        const row=queue.querySelector('[data-cruce="'+match.id+'"]');
        if(!row && !error)status.textContent='Mesas asignadas. El cruce ya está en juego.';
        row?.querySelectorAll('select')[slot].focus({preventScroll:true});
        return;
      }
      document.querySelectorAll('[data-match-id="'+match.id+'"] select.match-table')[slot]?.focus({preventScroll:true});
    };
    return select;
  }

  function card(match,pos,board,teams,isFinal) {
    const node=document.createElement('article');
    node.className='match'+(isFinal?' finalist':'');
    node.dataset.matchId=match.id;
    node.style.cssText='left:'+pos.x+'px;top:'+pos.y+'px;width:'+pos.width+'px';
    const label=document.createElement('p');label.className='match-label';label.textContent=match.label;node.append(label);
    const playable=match.a && match.b && !match.bye;
    const slot=i=>{
      const team=teams.get(i?match.b:match.a);
      const source=match.sources[i];
      const row=document.createElement(playable?'button':'div');
      row.className='player'+(!team?' placeholder':match.winner===team.id?' winner':'');
      const position=document.createElement('span');position.className='position';
      position.textContent=source.code || team?.position || '—';
      const name=document.createElement('span');name.className='name';
      const origin=state.matches.find(m=>m.id===source.matchId);
      name.textContent=team?.nombre || ((i?match.woB:match.woA)?'Libre':source.code || (source.outcome==='loser'?'Pierde ':'Gana ')+(origin?.label.split(' · ').pop()||''));
      const points=document.createElement('span');points.className='points';
      const tied=match.score[0]===2 && match.score[1]===2;
      const mark=team && match.winner===team.id && tied ? (match.penalties?' P':' T') : '';
      points.textContent=(match.score[i]??'—')+mark;
      if(tied)points.title='Triángulos '+match.totals.join('–')+(match.penalties?' · Definido por penales':'');
      if(playable){
        const draft=data.sheets[match.id] && !match.winner;
        const action=match.winner || data.actor!=='admin'?'Ver planilla':draft?'Continuar planilla':'Abrir planilla';
        row.type='button';
        row.dataset.side=i;
        row.title=action;
        if(draft)row.classList.add('saved');
        row.setAttribute('aria-haspopup','dialog');
        row.setAttribute('aria-label',team.nombre+' · '+points.textContent+' · '+action+' · '+match.label);
        row.onclick=()=>openSheet(match,i);
      }
      row.append(position,photo(),name,points);
      return row;
    };
    const center=document.createElement('div');center.className='match-call'+(match.tableCount===4?' four':'');
    for(let i=0;i<match.tableCount;i++)center.append(tableSelect(match,i));
    node.append(slot(0),center,slot(1));
    if(data.startedAt?.[match.id]){
      const elapsed=document.createElement('div');
      elapsed.className='elapsed'+(match.winner?' done':'');
      elapsed.dataset.start=Date.parse(data.startedAt[match.id]);
      if(match.winner)elapsed.dataset.end=Date.parse(data.sheets[match.id].validatedAt);
      node.append(elapsed);
    }
    board.append(node);return node;
  }

  // Misma distribución de grupos y llaves que torneos/grilla.js.
  function renderBoard(rounds, boardId, frameId, repechage=false) {
    const board=$(boardId),frame=$(frameId);board.replaceChildren();
    const W=206,G=28,depth=rounds.length-1,dual=view==='double'&&!repechage;
    const {positions,width,height}=window.LipaBracketLayout.build(rounds,dual);
    const headerSpace=viewer?0:40;
    for(const pos of positions.values()){pos.y+=headerSpace;pos.center+=headerSpace;}
    const players=new Map(data.teams.map(p=>[String(p.id),p]));
    const titles=rounds.map((round,index)=>{
      if(boardId==='#mainBoard')return 'Ganadores · Ronda '+(index+1);
      if(boardId==='#finalBoard')return round.length===1?'Final':round.length===2?'Semifinales':round.length===4?'Cuartos':round.length===8?'Octavos':round.length===16?'32 clasificados':'Eliminación directa · Ronda '+(index+1);
      if(repechage)return 'Repechaje · Ronda '+(index+1);
      return index===0?'Primera ronda':round.length===1?'Final':round.length===2?'Semifinal':round.length===4?'Cuartos':round.length===8?'Octavos':'Ronda '+(index+1);
    });
    const columns=new Map();
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.classList.add('connectors');svg.setAttribute('width',width);svg.setAttribute('height',height);svg.setAttribute('aria-hidden','true');
    rounds.forEach(round=>round.forEach(match=>{
      for(const source of match.sources||[]){
        const from=positions.get(source.matchId),to=positions.get(match.id);if(!from)continue;
        const right=from.x>to.x,x1=right?from.x:from.x+W,x2=right?to.x+W:to.x,mid=(x1+x2)/2;
        const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',`M ${x1} ${from.center} H ${mid} V ${to.center} H ${x2}`);svg.append(path);
      }
    }));board.append(svg);
    rounds.forEach((round,r)=>round.forEach(match=>{
      const pos=positions.get(match.id);
      const node=card(match,pos,board,players,r===depth,repechage);
      if(!columns.has(pos.x))columns.set(pos.x,{title:titles[r],cards:[]});
      columns.get(pos.x).cards.push(node);
    }));
    for(const [x,column] of [...columns].sort((a,b)=>a[0]-b[0])){
      const el=document.createElement('div');el.className='round-title';
      el.style.cssText=`left:${x}px;width:${W}px`;el.textContent=column.title.toUpperCase();

      board.append(el);
    }
    let boardHeight=height+headerSpace;
    if(boardId==='#finalBoard')rounds[depth].forEach((final,index)=>{
    const fp=positions.get(final.id),winner=players.get(final.winner);
    const crown=document.createElement('div');crown.className='champion';
    const cx=dual?fp.x:(depth+1)*(W+G),cy=dual?fp.y+185:fp.center-65;
    crown.style.cssText=`left:${cx-8}px;top:${cy}px;width:${W+16}px`;
    const crownTitle=document.createElement('small');crownTitle.textContent=repechage?(category==='tercera'?`CLASIFICADO ${index+1}`:'CLASIFICADO DEL REPECHAJE'):'★ CAMPEÓN ★';
    const winnerName=document.createElement('strong');winnerName.textContent=winner?.nombre || (repechage?(category==='tercera'?'Esperando clasificado':'Esperando clasificado'):'Esperando al campeón');

    crown.append(crownTitle,photo(winner),winnerName);board.append(crown);
    const finalPath=document.createElementNS(svg.namespaceURI,'path');
    finalPath.setAttribute('d',dual?`M ${fp.x+W/2} ${fp.y+150} V ${cy}`:`M ${fp.x+W} ${fp.center} H ${cx}`);svg.append(finalPath);
    boardHeight=Math.max(boardHeight,cy+145);
    });
    svg.setAttribute('height',boardHeight);
    dimensions.push({board,frame,width,height:boardHeight});
  }
  function renderGroups(){
    const board=$('#mainBoard'),frame=$('#mainFrame');board.replaceChildren();
    const players=new Map(data.teams.map(p=>[String(p.id),p]));
    const width=1260,groupHeight=1000,height=state.groups.length*groupHeight;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.classList.add('connectors');svg.setAttribute('width',width);svg.setAttribute('height',height);svg.setAttribute('aria-hidden','true');board.append(svg);
    function textBox(text,x,y,cls='group-caption',w=240){if(cls!=='group-heading'&&cls!=='group-footer')x+=120;const el=document.createElement('div');el.className=cls;el.textContent=text;el.style.cssText='left:'+x+'px;top:'+y+'px;width:'+w+'px';board.append(el);return el;}
    function line(a,b){const mid=(a.x+b.x)/2;const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','M '+a.x+' '+a.y+' H '+mid+' V '+b.y+' H '+b.x);svg.append(path);}
    state.groups.forEach(group=>{
      const top=(group.number-1)*groupHeight,positions=new Map();
      const heading=textBox('GRUPO '+group.number,0,top+10,'group-heading',width);
      heading.id='grupo'+group.number;const groupCards=[];
      textBox('PERDEDORES',0,top+65);textBox('PRIMERA RONDA',520,top+65);textBox('GANADORES',780,top+65);
      textBox('Cruce final',0,top+110);textBox('Primera instancia',260,top+110);textBox(group.count+' equipos',520,top+110);textBox('Segunda instancia',780,top+110);
      function place(m,x,y){x+=120;const pos={x,y:top+y,center:top+y+64,width:240};positions.set(m.id,pos);groupCards.push(card(m,pos,board,players,false,x<640));}
      group.initial.forEach((m,i)=>place(m,520,225+i*160));
      group.winners.forEach((m,i)=>place(m,780,275+i*380));
      group.losers.forEach((m,i)=>place(m,260,275+i*380));
      group.recovery.forEach((m,i)=>place(m,0,310+i*380));

      for(const m of [...group.winners,...group.losers,...group.recovery]){
        const to=positions.get(m.id);
        m.sources.forEach((src,i)=>{const from=positions.get(src.matchId);if(!from)return;
          if(group.recovery.includes(m)&&i===1)return;
          const left=from.x>to.x;line({x:left?from.x:from.x+240,y:from.center},{x:left?to.x+240:to.x,y:to.y+(i?102:30)});
        });
      }
      if(group.winners.length===2){
        textBox('Pierde → A',780,top+425);textBox('Pierde → B',780,top+805);
        textBox('B · viene del cruce inferior',0,top+460);textBox('A · viene del cruce superior',0,top+840);
      }else textBox('Pierde → Cruce final',780,top+425);
      function qualifier(m,code,x,i){const pos=positions.get(m.id),p=players.get(m.winner),el=textBox('',x,top+(i?590:500),'group-qualifier',240);const label=document.createElement('strong');label.textContent=code;const name=document.createElement('span');name.textContent=p?.nombre||'Por definir';el.append(label,photo(p),name);line({x:pos.x+120,y:i?pos.y:pos.y+128},{x:x+240,y:i?top+648:top+500});}
      group.winners.forEach((m,i)=>qualifier(m,group.codes.g[i],900,i));group.recovery.forEach((m,i)=>qualifier(m,group.codes.p[i],-120,i));
      textBox('Dos derrotas eliminan · '+(group.winners.length*2)+' clasificados',0,top+940,'group-footer',width);
    });
    dimensions.push({board,frame,width,height});
  }
  function applyZoom() {
    dimensions.forEach(({board,frame,width,height})=>{const scale=fitBoards?Math.max(.35,Math.min(1.2,(frame.parentElement.clientWidth-24)/width)):zoom;board.style.width=`${width}px`;board.style.height=`${height}px`;board.style.transform=`scale(${scale})`;frame.style.width=`${width*scale}px`;frame.style.height=`${height*scale}px`;});
    $('#zoom').value=Math.round(zoom*100);$('#zoomValue').textContent=`${Math.round(zoom*100)}%`;
  }
  function fit() { if(!dimensions.length)return;fitBoards=innerWidth>=760;zoom=fitBoards?Math.max(.35,Math.min(1.2,($('#mainFrame').parentElement.clientWidth-24)/dimensions[0].width)):.85;applyZoom(); }

  let offset=0;
  function tick(){
    const now=Date.now()+offset;
    for(const el of document.querySelectorAll('.elapsed')){
      const seconds=Math.max(0,Math.floor(((Number(el.dataset.end)||now)-Number(el.dataset.start))/1000));
      const time=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60]
        .map(n=>String(n).padStart(2,'0')).join(':');
      el.textContent=(el.dataset.end?'Duración · ':'En juego · ')+time;
    }
  }
  setInterval(tick,1000);

  const finder=$('#finder'),query=$('#query'),results=$('#results');
  const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  let searchingPlayers=false,highlight;
  function mark(){
    if(!highlight)return;
    const {id,side,slot,team,table}=highlight;
    const card=$('[data-match-id="'+id+'"]');
    if(!card)return;
    const match=state.matches.find(m=>m.id===id);
    const location=data.mesas?.[id]?.[slot];
    const target=team ? ([match.a,match.b][side]===team && card.querySelector('[data-side="'+side+'"]'))
      : (location && location.piso===table.piso && location.mesa===table.mesa && card.querySelectorAll('select')[slot]);
    if(target)target.classList.add('found');
    return target;
  }
  function result(title,detail,target){
    const button=document.createElement('button'),sub=document.createElement('small');
    sub.textContent=detail;
    button.append(title,sub);
    button.disabled=!target;
    button.onclick=()=>{
      finder.close();
      document.querySelectorAll('.found').forEach(el=>el.classList.remove('found'));
      highlight=target;
      const el=mark();
      if(!el)return;
      el.focus({preventScroll:true});
      el.scrollIntoView({block:'center',inline:'center'});
    };
    results.append(button);
  }
  function suggestions(){
    results.replaceChildren();
    const term=normalize(query.value);
    const teams=new Map(data.teams.map(t=>[t.id,t.nombre]));
    if(searchingPlayers){
      const players=new Map();
      for(const team of data.teams)for(const p of team.players)
        players.set(p.id,{name:p.nombre,team:team.nombre});
      for(const [id,s] of Object.entries(data.sheets)){
        s.lineups.forEach((ids,side)=>ids.forEach((pid,i)=>{
          if(i>=3 && s.final && !s.final.scores[3])return;
          const p=players.get(pid)||{name:s.names[side][i]};
          const time=Date.parse(s.validatedAt||s.savedAt||data.startedAt?.[id])||0;
          if(!p.target || time>=p.time){
            p.target={id,side,team:s.sides[side]};
            p.team=teams.get(s.sides[side]);
            p.time=time;
            p.detail=state.matches.find(m=>m.id===id).label+(s.final?'':' · Borrador');
          }
          players.set(pid,p);
        }));
      }
      for(const p of [...players.values()].sort((a,b)=>a.name.localeCompare(b.name,'es'))){
        if(term.split(/\s+/).every(word=>normalize(p.name).includes(word)))
          result(p.name,p.team+' · '+(p.detail||'Sin partidos registrados'),p.target);
      }
    }else{
      for(const [id,slots] of Object.entries(data.mesas||{})){
        const m=state.matches.find(match=>match.id===id);
        slots.forEach((table,slot)=>{
          if(!table)return;
          const title='Mesa '+table.mesa+' · '+table.piso;
          if(/^\d+$/.test(term)?String(table.mesa)!==term:!normalize(title).includes(term))return;
          result(title,teams.get(m.a)+' vs. '+teams.get(m.b)+' · '+(slot===3?'Pareja':'Individual '+(slot+1)),{id,slot,table});
        });
      }
    }
    if(!results.children.length)results.textContent=searchingPlayers?'Sin coincidencias.':'No hay mesas en juego para esta búsqueda.';
  }
  function find(players){
    if(!state || savingTable)return;
    searchingPlayers=players;
    $('#findTitle').textContent=players?'Buscar jugador':'Mesas en juego';
    query.placeholder=players?'Nombre o apellido':'Número o piso';
    query.value='';
    suggestions();
    finder.showModal();
    query.focus();
    load();
  }
  query.oninput=suggestions;
  $('#findPlayer').onclick=()=>find(true);
  $('#findTable').onclick=()=>find(false);

  function render(){
    dimensions.length=0;
    state=Verano.bracket(data.teams,data.sheets);
    const count=state.groups.length,perGroup=(state.groups[0]?.winners.length||0)*2;
    $('#groupLinks').replaceChildren();
    for(const g of state.groups){
      const a=document.createElement('a');
      a.href='#grupo'+g.number;a.textContent='Grupo '+g.number;
      $('#groupLinks').append(a);
    }
    $('#mainSection').hidden=!count;
    $('#groupTitle').textContent=count+(count===1?' GRUPO':' GRUPOS')+' · '+perGroup+' CLASIFICADOS POR GRUPO';
    $('#teamCount').textContent=data.teams.length+' equipos';
    $('#finalCount').textContent=(count?count*perGroup:2)+' equipos · Una derrota elimina';
    $('#finalLink').hidden=false;
    $('#bracketPanel').hidden=false;$('#setup').hidden=true;
    $('#viewToggle').textContent=view==='double'?'VER SIMPLE':'VER DOBLE';
    if(count)renderGroups();
    renderBoard(state.knockout,'#finalBoard','#finalFrame');
    tick();
    mark();
    if(finder.open)suggestions();
    if(queue.open)renderQueue();
    applyZoom();
  }

  function setup(){
    $('#setup').hidden=false;
    const fields=$('#seeds');
    const n=data.catalog.length;
    const sizes=Verano.groupSizes(n);
    const short=data.catalog.filter(t=>t.count<5);
    const incomplete=n<2 || n!==data.registered || short.length>0;
    $('#create').disabled=$('#shuffle').disabled=incomplete;
    $('.toolbar').hidden=true;
    $('#drawSummary').textContent=n+(n===1?' equipo inscripto':' equipos inscriptos')+(sizes.length?' · '+sizes.map((size,i)=>'Grupo '+(i+1)+' ('+size+')').join(' · '):n===2?' · Final directa':'');
    $('#status').textContent=n!==data.registered?'Hay equipos inscriptos que ya no figuran en 3.ª. Revisá las inscripciones.'
      :n<2?'Se necesitan al menos dos inscriptos para el sorteo.'
      :short.length?'Faltan jugadores activos para completar cinco en '+short.map(t=>t.nombre).join(', ')+'.'
      :'Sorteá los equipos o elegí el orden manualmente. Al crear la grilla se cierran las inscripciones.';
    const previous=Array.from(fields.querySelectorAll('select'),s=>s.value);
    fields.replaceChildren();
    if(incomplete)return;
    const groups=sizes.flatMap((size,i)=>Array(size).fill(i+1));
    for(let i=0;i<n;i++){
      const label=document.createElement('label');
      label.textContent=(groups[i]?'Grupo '+groups[i]:'Final')+' · Puesto '+(i+1);
      const select=document.createElement('select');select.required=true;
      select.add(new Option('Elegir equipo',''));
      for(const t of data.catalog)select.add(new Option(t.nombre+' ('+t.count+')',t.id));
      if(previous[i] && data.catalog.some(t=>t.id===previous[i]))select.value=previous[i];
      label.append(select);fields.append(label);
    }
    const order=()=>Array.from(fields.querySelectorAll('select'),s=>s.value);
    fields.onchange=()=>{
      const used=new Set(order());
      for(const option of fields.querySelectorAll('option'))option.disabled=!!option.value && !option.selected && used.has(option.value);
    };
    fields.onchange();
    $('#shuffle').onclick=()=>{
      const ids=data.catalog.map(t=>t.id);
      for(let i=ids.length-1;i>0;i--){
        const j=Math.floor(Math.random()*(i+1));
        [ids[i],ids[j]]=[ids[j],ids[i]];
      }
      fields.querySelectorAll('select').forEach((select,i)=>select.value=ids[i]);
      fields.onchange();
    };
    $('#setup').onsubmit=e=>{
      e.preventDefault();
      if(confirm('¿Crear la grilla con '+n+' equipos y cerrar las inscripciones?'))load({type:'create',drawEpoch:data.drawEpoch,order:order()});
    };
  }

  const resetDialog=$('#resetDialog'),confirmReset=$('#confirmReset'),cancelReset=$('#cancelReset');
  let resetting=false,cancellingDraw=false;
  $('#resetGrid').onclick=()=>showReset(false);
  $('#cancelDraw').onclick=()=>showReset(true);
  function showReset(cancelDraw){
    if(savingTable || !state || data.actor!=='admin')return;
    requestVersion++;
    cancellingDraw=cancelDraw;
    $('#resetTitle').textContent=cancelDraw?'¿Cancelar el sorteo de 5 de Verano?':'¿Vaciar la grilla de 5 de Verano?';
    $('#resetKeep').textContent=cancelDraw
      ?'Se perderá el orden del sorteo. Volverás a Inscripciones para agregar o quitar equipos y sortear de nuevo. Se conservan los inscriptos, contactos, pagos y señas.'
      :'Se conservan las inscripciones, los pagos, las señas, los equipos y el orden del sorteo.';
    cancelReset.textContent=cancelDraw?'Volver':'Cancelar';
    confirmReset.textContent=cancelDraw?'Sí, cancelar sorteo':'Sí, vaciar grilla';
    const sheets=Object.values(data.sheets);
    const validated=sheets.filter(s=>s.final).length;
    $('#resetSummary').textContent='Se eliminarán todos los resultados y borradores. Planillas validadas: '+validated+' · Borradores: '+(sheets.length-validated)+'.';
    $('#resetError').textContent='';
    confirmReset.disabled=false;
    resetDialog.showModal();
  };
  resetDialog.oncancel=e=>{if(resetting)e.preventDefault();};
  cancelReset.onclick=()=>resetDialog.close();
  resetDialog.onclose=()=>load();
  confirmReset.onclick=async()=>{
    if(resetting || !resetDialog.open)return;
    resetting=true;
    confirmReset.disabled=cancelReset.disabled=true;
    try{
      const next=await veranoApi({type:cancellingDraw?'cancelDraw':'reset',drawEpoch:data.drawEpoch,confirm:true,revision:data.revision});
      if(cancellingDraw){
        location.replace('./inscripciones.html');
        return;
      }
      data=next;
      offset=(data.serverTime||Date.now())-Date.now();
      highlight=null;
      render();
      resetDialog.close();
      const notice=$('#notice');
      notice.textContent='Grilla vaciada. Se conservaron los equipos y el sorteo.';
      notice.hidden=false;
      clearTimeout(noticeTimer);
      noticeTimer=setTimeout(()=>{notice.hidden=true;},5000);
    }catch(error){
      $('#resetError').textContent=error.message+' Cerrá esta ventana y revisá la grilla.';
    }finally{
      resetting=false;
      cancelReset.disabled=false;
    }
  };

  async function load(action){
    if(loading || dialog.open || resetDialog.open || savingTable)return;
    const version=++requestVersion;
    loading=true;
    try{
      const next=await veranoApi(action);
      if(version!==requestVersion)return;
      const first=!state;
      const changed=first || ['sheets','mesas','enabledTables','startedAt','teams'].some(key=>JSON.stringify(next[key])!==JSON.stringify(data[key]));
      const setupChanged=!data || next.registered!==data.registered || JSON.stringify(next.catalog)!==JSON.stringify(data.catalog);
      data=next;
      offset=(data.serverTime||Date.now())-Date.now();
      $('#registrationLink').hidden=data.actor!=='admin';
      if(!data.teams.length){
        if(state){location.replace('./inscripciones.html');return;}
        if(setupChanged)setup();
        return;
      }
      $('.toolbar').hidden=false;
      $('#openMatches').disabled=false;
      $('#resetGrid').hidden=data.actor!=='admin' || !Number.isInteger(data.revision);
      $('#cancelDraw').hidden=$('#resetGrid').hidden || !Number.isInteger(data.drawEpoch);
      if(changed)render();
      if(first){
        fit();
        const initial=$('#mainBoard .match'), pane=$('#mainSection .board-scroll');
        if(initial && pane.scrollWidth>pane.clientWidth){
          const r=initial.getBoundingClientRect();
          pane.scrollLeft=r.left+r.width/2-pane.getBoundingClientRect().left-pane.clientWidth/2;
        }
      }
      $('#status').textContent=[window.demoLabel,'En el 2–2 gana quien suma más triángulos (T). Si también empatan, se define por penales (P).'].filter(Boolean).join(' · ');
      if(first && new URLSearchParams(location.search).get('partidos')==='1')openQueue();
    }catch(e){if(version===requestVersion)(queue.open?queueStatus:$('#status')).textContent=e.message;}
    finally{loading=false;}
  }
  $('#viewToggle').onclick=()=>{if(state){view=view==='double'?'simple':'double';render();fit();$('#finalSection').scrollIntoView();}};
  $('#fitView').onclick=fit;
  $('#zoom').oninput=e=>{fitBoards=false;zoom=Number(e.target.value)/100;applyZoom();};
  window.addEventListener('resize',()=>{if(fitBoards)fit();});
  window.addEventListener('pageshow',e=>{if(e.persisted)load();});
  setInterval(()=>{if(!document.hidden && data && !queue.open)load();},15000);
  load();
})();
