'use strict';
const {categories}=require('../../frontend/estadisticas/resultados.json');
const {build}=require('../../frontend/torneos/grilla-engine');
const {calculate}=require('../../frontend/estadisticas/calculos');
const editions=Object.entries(categories).map(([category,data])=>{
  const {matches}=build(data.players,data.results,category);
  const names=new Map(data.players.map(p=>[p.id,p.nombre]));
  return {category,names,rows:calculate(data,category).rows,matches:matches.filter(m=>m.winner&&!m.bye),timings:data.timings};
});
function history(ids){
  return editions.flatMap(({category,names,rows,matches,timings})=>{
    const player=rows.find(p=>ids.includes(p.id));
    if(!player)return [];
    const games=matches.filter(m=>m.a===player.id||m.b===player.id).map(m=>{
      const side=m.a===player.id?0:1;
      return {type:'singles',stage:m.label,opponents:[names.get(side?m.a:m.b)],score:[m.score[side],m.score[1-side]],won:m.winner===player.id,endedAt:timings[m.id]?.endedAt};
    }).reverse();
    return [{name:'Fin de Año LIPA · 22/11/2026',category:category==='segunda'?'Segunda':'Tercera',discipline:'Individual · Puesto '+player.position+'°',games}];
  });
}
module.exports={history};
