window.LipaColumnSearch=(()=>{
  const searches=new Map();
  const normalize=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es').trim();
  return function columnSearch(cards,title,key){
    const form=document.createElement('form');form.className='column-search';form.setAttribute('role','search');
    const input=document.createElement('input');input.type='search';input.placeholder='Buscar jugador';input.autocomplete='off';
    input.setAttribute('aria-label','Buscar jugador en '+title);
    const next=document.createElement('button');next.type='submit';next.textContent='↓';next.title='Ir a la siguiente coincidencia';
    next.setAttribute('aria-label',next.title);
    const count=document.createElement('output');count.setAttribute('aria-live','polite');
    form.append(input,next,count);
    const names=cards.flatMap(card=>Array.from(card.querySelectorAll('.player:not(.placeholder) .name'),node=>({node,name:normalize(node.textContent)})));
    let hits=[],index=0;
    function update(){
      const words=normalize(input.value).split(/\s+/).filter(Boolean);
      hits=[];index=0;
      for(const item of names){
        const found=words.length>0 && words.every(word=>item.name.includes(word));
        item.node.closest('.player').classList.toggle('search-hit',found);
        if(found)hits.push(item.node);
      }
      next.disabled=!hits.length;
      count.textContent=words.length?(hits.length?hits.length+(hits.length===1?' coincidencia':' coincidencias'):'Sin coincidencias'):'';
      if(words.length)searches.set(key,input.value);else searches.delete(key);
    }
    input.value=searches.get(key)||'';update();
    input.addEventListener('input',update);
    form.addEventListener('submit',event=>{
      event.preventDefault();if(!hits.length)return;
      const hit=hits[index];hit.scrollIntoView({block:'center',inline:'nearest'});
      count.textContent=(index+1)+' de '+hits.length;index=(index+1)%hits.length;
    });
    return form;
  };
})();
(function(root){
  const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  function latest(matches,timings,id){
    return matches.map((match,index)=>({match,index,time:timings?.[match.id]||{}}))
      .filter(({match})=>!match.bye && (String(match.a)===String(id)||String(match.b)===String(id)))
      .sort((a,b)=>{
        const priority=x=>x.time.status==='playing'&&!x.match.winner?3:x.match.winner||x.match.score.some(n=>n!==null)?2:1;
        return priority(b)-priority(a) || (Date.parse(b.time.finishedAt||b.time.endedAt||b.time.startedAt)||0)-(Date.parse(a.time.finishedAt||a.time.endedAt||a.time.startedAt)||0) || b.index-a.index;
      })[0]?.match;
  }
  if(typeof module==='object'&&module.exports){module.exports={latest,normalize};return;}
  let context,form,input,list,table,output,previousCategory,tableSignature;
  function jump(match){
    if(!match){output.textContent='No hay un partido disponible.';return;}
    document.querySelectorAll('.waiting-target').forEach(n=>n.classList.remove('waiting-target'));
    const node=[...document.querySelectorAll('article[data-match-id]')].find(n=>n.dataset.matchId===match.id);
    if(node){node.classList.add('waiting-target');node.scrollIntoView({block:'center',inline:'center'});output.textContent=match.label;}
  }
  root.LipaTournamentSearch=function(next){
    if(!next.container)return;context=next;
    if(!form){
      form=document.createElement('form');form.className='global-player-search';form.setAttribute('role','search');
      const label=document.createElement('label');label.textContent='Buscar jugador · todos los cruces';
      input=document.createElement('input');input.type='search';input.placeholder='Nombre del jugador';input.setAttribute('list','tournamentCandidates');input.autocomplete='off';label.append(input);
      list=document.createElement('datalist');list.id='tournamentCandidates';
      const go=document.createElement('button');go.textContent='Ir al partido';go.type='submit';
      const tableLabel=document.createElement('label');tableLabel.textContent='Mesa en juego';table=document.createElement('select');table.setAttribute('aria-label','Buscar por mesa en juego');tableLabel.append(table);
      output=document.createElement('output');output.setAttribute('aria-live','polite');
      form.append(label,list,go,tableLabel,output);next.container.append(form);
      function candidates(){const words=normalize(input.value).split(/\s+/).filter(Boolean);return context.data.players.filter(p=>p.id&&words.every(w=>normalize(p.nombre).includes(w)));}
      input.addEventListener('input',()=>{list.replaceChildren(...candidates().slice(0,20).map(p=>new Option(p.nombre,p.nombre)));});
      input.addEventListener('change',()=>{const exact=context.data.players.filter(p=>p.id&&normalize(p.nombre)===normalize(input.value));if(exact.length===1)jump(latest(context.state.matches,context.data.timings,exact[0].id));});
      form.addEventListener('submit',event=>{event.preventDefault();const found=candidates(),exact=found.filter(p=>normalize(p.nombre)===normalize(input.value));const hits=exact.length?exact:found;if(hits.length!==1){output.textContent=hits.length?'Elegí un nombre de las sugerencias.':'Sin coincidencias.';return;}jump(latest(context.state.matches,context.data.timings,hits[0].id));});
      table.addEventListener('change',()=>jump(context.state.matches.find(m=>m.id===table.value)));
    }
    if(previousCategory!==next.category){input.value='';output.textContent='';list.replaceChildren();previousCategory=next.category;}
    const playing=next.state.matches.filter(m=>!m.winner&&next.data.timings?.[m.id]?.status==='playing');
    const locations=playing.map(m=>({m,place:next.data.occupied?.find(t=>t.matchId===m.id&&t.category===next.category)||next.data.timings?.[m.id]?.table||next.data.assignments?.[m.id]})).filter(x=>x.place?.mesa)
      .sort((a,b)=>a.place.mesa-b.place.mesa||String(a.place.piso).localeCompare(String(b.place.piso)))
      ;
    const signature=JSON.stringify([next.category,locations.map(({m,place})=>[m.id,place.mesa,place.piso])]);
    if(signature===tableSignature)return;tableSignature=signature;
    const selected=table.value;table.replaceChildren(new Option('Elegir mesa',''));
    locations.forEach(({m,place})=>table.add(new Option('Mesa '+place.mesa+' · '+place.piso,m.id)));
    table.value=selected;
  };
})(typeof window==='object'?window:globalThis);
