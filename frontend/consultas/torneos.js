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
    const card=add(root,'article','match-card tournament-game '+(game.won?'win':'loss'));
    const body=add(card,'div','game-body');
    if(game.type==='singles'){
      add(body,'p','game-stage',game.stage);
      add(body,'h4','match-title','Contra '+game.opponents[0]);
    }else{
    const mode=game.type==='pair'?'Pareja':'Individual '+game.position;
    add(body,'p','game-stage',game.stage+' · '+mode);
    add(body,'h4','match-title',game.team+' vs. '+game.opponentTeam);
    const partner=game.partner?'Con '+game.partner+' · ':'';
    add(body,'p','game-rivals',partner+'Contra '+game.opponents.join(' y '));
    let teamResult='Cruce '+game.teamScore.join('–');
    if(game.teamScore[0]===game.teamScore[1] && game.teamTotals){
      teamResult+=' · Triángulos '+game.teamTotals.join('–');
      if(!game.penalties)teamResult+=' · Ganó '+(game.teamTotals[0]>game.teamTotals[1]?game.team:game.opponentTeam)+' por triángulos';
    }
    if(game.penalties)teamResult+=' · Ganó '+game.penalties+' por penales';
    const details=add(body,'div','game-details');
    add(details,'span','',teamResult);
    if(game.validatedAt){
      const time=add(details,'time','','Validado el '+date.format(new Date(game.validatedAt)));
      time.dateTime=game.validatedAt;
    }
    }
    const result=add(card,'div','game-score');
    const score=add(result,'strong','',game.score.join('–'));
    score.setAttribute('aria-label',game.score[0]+' triángulos a favor y '+game.score[1]+' en contra');
    add(result,'span','result-pill '+(game.won?'win':'loss'),game.won?'Ganado':'Perdido');
  }

  function renderTournament(event) {
    const section=add(tournaments,'section','tournament-edition');
    const header=add(section,'div','tournament-heading');
    const title=add(header,'div','');
    add(title,'h3','',event.name);
    add(title,'p','',event.category+' · '+event.discipline);
    const counts=add(header,'div','tournament-counts');
    const games=event.games;
    const wins=games.filter(g=>g.won).length;
    const pairs=games.filter(g=>g.type==='pair').length;
    const totals=games.reduce((sum,g)=>[sum[0]+g.score[0],sum[1]+g.score[1]],[0,0]);
    for(const [label,value] of [['Jugados',games.length],['Individuales',games.length-pairs],['En pareja',pairs],
        ['Ganados',wins],['Perdidos',games.length-wins],['Triángulos +/−',totals.join(' / ')]]){
      const item=add(counts,'div','');
      add(item,'strong','',value);
      add(item,'span','',label);
    }
    for(const game of games)gameCard(section,game);
  }

  function clear(){
    controls.hidden=true;
    tournaments.replaceChildren();
    activate(league);
  }

  function render(name,events){
    controls.hidden=false;
    tournaments.replaceChildren();
    const title=add(tournaments,'div','tournament-player');
    add(title,'h2','summary-title',name);
    add(title,'p','summary-meta','Historial de torneos · No suma al ranking ni al RAD de la Superliga.');
    if(!Array.isArray(events)){
      add(tournaments,'p','status-box','No se pudo consultar el historial de torneos de este jugador.');
    }else if(!events.length){
      add(tournaments,'p','status-box','Este jugador todavía no tiene partidos de torneos validados.');
    }else{
      for(const event of events)renderTournament(event);
    }
  }
  window.LipaPlayerTournaments={render,clear};
})();
