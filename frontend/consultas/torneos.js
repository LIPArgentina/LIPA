(() => {
  'use strict';
  const controls = document.getElementById('playerSections');
  const league = document.getElementById('leagueHistory');
  const tournaments = document.getElementById('tournamentHistory');
  const buttons = controls.querySelectorAll('button');
  const date = new Intl.DateTimeFormat('es-AR', {
    timeZone:'America/Argentina/Buenos_Aires', day:'numeric', month:'short', year:'numeric'
  });

  function activate(panel) {
    for (const button of buttons) {
      button.setAttribute('aria-pressed',String(button.getAttribute('aria-controls')===panel.id));
    }
    league.hidden = panel!==league;
    tournaments.hidden = panel!==tournaments;
  }

  buttons.forEach(button=>button.addEventListener('click',()=>{
    activate(document.getElementById(button.getAttribute('aria-controls')));
  }));

  function add(parent,tag,cls,text) {
    const node=document.createElement(tag);
    node.className=cls;
    if (text!=null) node.textContent=text;
    parent.append(node);
    return node;
  }

  function gameCard(root,game) {

    const cls=game.won?'win':'loss';
    const card=add(root,'article','match-card '+cls);
    const head=add(card,'div','match-head');
    const body=add(head,'div','');
    if(game.type==='singles'){
      add(body,'h3','match-title',game.stage);
      add(body,'p','match-rival','vs '+game.opponents[0]);
    }else{
      const mode=game.type==='pair'?'Pareja':'Individual '+game.position;
      add(body,'h3','match-title',game.team+' vs. '+game.opponentTeam);
      add(body,'p','match-rival',game.stage+' · '+mode);
      const partner=game.partner?'Con '+game.partner+' · ':'';
      add(body,'p','match-rival',partner+'Contra '+game.opponents.join(' y '));
      let teamResult='Cruce '+game.teamScore.join('–');
      if(game.teamScore[0]===game.teamScore[1] && game.teamTotals){
        teamResult+=' · Triángulos '+game.teamTotals.join('–');
        if(!game.penalties)teamResult+=' · Ganó '+(game.teamTotals[0]>game.teamTotals[1]?game.team:game.opponentTeam)+' por triángulos';
      }
      if(game.penalties)teamResult+=' · Ganó '+game.penalties+' por penales';
      add(body,'p','match-rival',teamResult);
    }
    add(body,'span','result-pill '+cls,game.won?'Ganado':'Perdido');
    const stamp=game.validatedAt || game.endedAt;
    if(stamp && Number.isFinite(Date.parse(stamp))){
      const time=add(head,'time','match-date',(game.validatedAt?'Validado el ':'')+date.format(new Date(stamp)));
      time.dateTime=stamp;
    }
    const stats=add(card,'div','match-stats');
    ['a favor','en contra'].forEach((label,i)=>{
      const stat=add(stats,'div','stat '+(i===Number(!game.won)?cls:''));
      add(stat,'span','','Triángulos '+label);
      add(stat,'strong','',game.score[i]);
    });
  }

  function renderTournament(event,name,photo){
    const section=add(tournaments,'section','tournament-edition');
    const header=add(section,'div','summary-box');
    const player=add(header,'div','summary-player');
    const title=add(player,'div','summary-player-title');
    if(photo) title.innerHTML=photo;
    add(title,'h2','summary-title',name);
    add(player,'p','summary-meta',event.name);
    const [discipline,place]=event.discipline.split(' · Puesto ');
    add(player,'p','summary-meta',event.category+' · '+discipline);
    const counts=add(header,'div','summary-stats');
    const games=event.games;
    const wins=games.filter(g=>g.won).length;
    const pairs=games.filter(g=>g.type==='pair').length;
    const totals=games.reduce((sum,g)=>[sum[0]+g.score[0],sum[1]+g.score[1]],[0,0]);

    const rate=games.length?Math.round(1000*wins/games.length)/10:0;
    for(const [label,value,style] of [
      ['puesto',place||'—','ranking'],['partidos jugados',games.length],
      ['ganados',wins,'win'],['perdidos',games.length-wins,'loss'],
      ['triángulos a favor',totals[0],'tri-favor'],['triángulos en contra',totals[1],'tri-contra'],
      ['efectividad',rate+'%','eff'],['individuales / parejas',(games.length-pairs)+' / '+pairs,'eff']
    ]){
      const item=add(counts,'div','summary-count'+(style?' summary-'+style:''));
      add(item,'strong','',value);
      add(item,'span','',label);
    }
    const list=add(section,'div','results-list');
    for(const game of games)gameCard(list,game);
  }

  function clear(){
    controls.hidden=true;
    tournaments.replaceChildren();
    activate(league);
  }

  function render(name,events,photo){
    controls.hidden=false;
    tournaments.replaceChildren();
    const title=add(tournaments,'div','tournament-player');
    if(!events?.length)add(title,'h2','summary-title',name);
    add(title,'p','summary-meta','Historial de torneos · No suma al ranking ni al RAD de la Superliga.');
    if(!Array.isArray(events)){
      add(tournaments,'p','status-box','No se pudo consultar el historial de torneos de este jugador.');
    }else if(!events.length){
      add(tournaments,'p','status-box','Este jugador todavía no tiene partidos de torneos validados.');
    }else{
      for(const event of events)renderTournament(event,name,photo);
    }
  }
  window.LipaPlayerTournaments={render,clear};
})();
