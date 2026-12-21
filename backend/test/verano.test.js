const {test}=require('node:test');
const assert=require('node:assert/strict');
const rules=require('../../frontend/verano/reglas');
const tournament=require('../../frontend/verano/torneo');
const express=require('express');
const jwt=require('jsonwebtoken');
const routes=require('../src/routes/verano.routes');
const {getPlayerTournaments}=require('../src/torneosJugador');

const catalog=Array.from({length:16},(_,i)=>({
  id:String(i+1),nombre:'Equipo '+(i+1),
  players:Array.from({length:7},(_,j)=>({id:String(i*100+j+1),nombre:'Jugador '+i+'-'+j}))
}));
const order=catalog.map(t=>t.id);
const create=()=>tournament.create(order,catalog);
const sweep=[[5,4],[5,3],[5,0]];
const split=[[5,4],[3,5],[5,1]];
const byTriangles=[...split,[2,4]]; // 15–14
const tied=[[5,4],[3,5],[5,2],[2,4]]; // 15–15
function request(m={id:'de-w0-0',a:'1',b:'2'}){
  const sides=[m.a,m.b];
  return {id:m.id,type:'validate',sides,version:0,scores:m.tableCount===4?[...sweep,[4,1]]:sweep,
    players:sides.map(id=>catalog.find(t=>t.id===id).players.slice(0,5).map(p=>p.id))};
}

test('Dos o más participantes distintos y planteles activos de cinco o más',()=>{
  assert.throws(()=>tournament.create(order.slice(0,1),catalog));
  assert.equal(tournament.create(order.slice(1),catalog).teams.length,15);
  assert.throws(()=>tournament.create([...order.slice(1),'2'],catalog));
  assert.throws(()=>tournament.create(order,catalog.slice(1)));
  assert.throws(()=>tournament.create(order,[{...catalog[0],players:[]},...catalog.slice(1)]));
});
test('no admite otro plantel, repeticiones ni jugadores de baja',()=>{
  for(const invalid of ['1','101','99999','',null]){
    const a=request();a.players[0][4]=invalid;
    assert.throws(()=>tournament.update(create(),catalog,'admin',a));
  }
  const a=request();a.players[0][4]='7';
  assert.doesNotThrow(()=>tournament.update(create(),catalog,'admin',a));
});
test('solo se aceptan tanteos completos de bola 10 y la pareja si hubo 2-1',()=>{
  const sides=['1','2'];
  assert.deepEqual(rules.result(sweep,null,sides).points,[3,0]);
  assert.deepEqual(rules.result([...split,[4,2]],null,sides).points,[3,1]);
  assert.deepEqual(rules.result([...split,[4,2]],null,sides).totals,[17,12]);
  for(const invalid of [split,[...sweep,[4,2]],[...split,[4,4]],[...split,[5,1]],[...split,[3,2]],
    ...[[0,0],[4,1],[6,1],[5,5],[5,-1],[5,2.5],[5,null],['5',0]].map(pair=>[pair,...sweep.slice(1)])]){
    assert.throws(()=>rules.result(invalid,null,sides));
  }
  assert.throws(()=>rules.result(sweep,'1',sides));
  assert.throws(()=>rules.result(tied,null,sides));
  assert.throws(()=>rules.result(tied,'3',sides));
});
test('el 2–2 se define por la suma de los cuatro partidos y mantiene el marcador',()=>{
  const event=create();
  const a=request();
  tournament.update(event,catalog,'admin',{...a,scores:byTriangles});
  const tree=rules.bracket(event.teams,event.sheets);
  assert.deepEqual(tree.main[0][0].score,[2,2]);
  assert.deepEqual(tree.main[0][0].totals,[15,14]);
  assert.equal(tree.main[1][0].a,'1');
  assert.equal(tree.rep[0][0].a,'2');
  assert.equal(tree.main[0][0].penalties,null);
  assert.deepEqual(tournament.playerHistory(event,104)[0].games[0].teamTotals,[14,15]);
  assert.deepEqual(tournament.playerHistory(event,4)[0].games[0].teamTotals,[15,14]);
  const reverse=byTriangles.map(([a,b])=>[b,a]);
  tournament.update(event,catalog,'admin',correction(event,reverse));
  assert.equal(rules.bracket(event.teams,event.sheets).main[1][0].a,'2');
  tournament.update(event,catalog,'admin',correction(event,tied,'1'));
  assert.equal(event.sheets[a.id].final.penalties,'1');
  tournament.update(event,catalog,'admin',correction(event,reverse));
  assert.equal(event.sheets[a.id].final.penalties,null);
  assert.equal(event.sheets[a.id].final.winner,'2');
});
test('los penales requieren empate en puntos y triángulos, también en borradores',()=>{
  for(const type of ['save','validate']){
    assert.throws(()=>tournament.update(create(),catalog,'admin',
      {...request(),type,scores:byTriangles,penalties:'2'}),/triángulos/);
  }
  const event=create();
  tournament.update(event,catalog,'admin',{...request(),type:'save',scores:tied});
  assert.equal(event.sheets[request().id].final,undefined);
  assert.throws(()=>rules.result(tied,null,order.slice(0,2)),/penales/);
  assert.equal(rules.summary([...split,[1,3]]).needsPenalties,false);
});
test('la pareja puede dar vuelta la ventaja de triángulos y los puntos tienen prioridad',()=>{
  const sides=['1','2'];
  const final=rules.result([...split,[0,4]],null,sides);
  assert.deepEqual(final.totals,[13,14]);
  assert.equal(final.winner,'2');
  const win=rules.result([[5,4],[5,4],[0,5],[4,3]],null,sides);
  assert.deepEqual(win.totals,[14,16]);
  assert.equal(win.winner,'1');
  const event=tournament.create(sides,catalog);
  tournament.update(event,catalog,'admin',{...request(),id:'mx-k0-0',scores:byTriangles});
  const tree=rules.bracket(event.teams,event.sheets);
  assert.equal(tree.champion,'1');
  assert.deepEqual(tree.final.totals,[15,14]);
});
test('los penales deciden quién avanza, sin inventar un quinto punto',()=>{
  const e=create();
  tournament.update(e,catalog,'admin',{...request(),scores:tied,penalties:'2'});
  const t=rules.bracket(e.teams,e.sheets);
  assert.deepEqual(t.main[0][0].score,[2,2]);
  assert.equal(t.main[1][0].a,'2');
  assert.equal(t.rep[0][0].a,'1');
  assert.equal(t.main[0][0].penalties,'2');
});
test('un borrador no clasifica y cada cruce controla su propia versión',()=>{
  const e=create(),a=request();
  assert.throws(()=>tournament.update(e,catalog,'1',a),{status:403});
  tournament.update(e,catalog,'admin',{...a,type:'save',scores:[[5,3],[2,0],[null,null]]});
  assert.equal(rules.bracket(e.teams,e.sheets).main[1][0].a,null);
  assert.throws(()=>tournament.update(e,catalog,'admin',a),{status:409});
  assert.throws(()=>tournament.update(e,catalog,'admin',{...a,id:'de-w1-0'}),{status:409});
  tournament.update(e,catalog,'admin',request({id:'de-w0-1',a:'3',b:'4'}));
  tournament.update(e,catalog,'admin',{...a,version:1});
  assert.throws(()=>tournament.update(e,catalog,'admin',{...a,version:2}),{status:409});
});
test('torneo completo de 27 cruces, grupos y eliminación directa',()=>{
  const e=create();
  for(let i=0;i<27;i++){
    const t=rules.bracket(e.teams,e.sheets);
    const m=t.matches[i];
    assert(m.a && m.b && m.a!==m.b);
    if(i===20){
      assert.equal(new Set(t.knockout[0].flatMap(x=>[x.a,x.b])).size,8);
      assert(t.knockout[0].every(x=>(Number(x.a)<=8)!==(Number(x.b)<=8)));
    }
    tournament.update(e,catalog,'admin',{...request(m),scores:tied,penalties:m.b});
  }
  const t=rules.bracket(e.teams,e.sheets);
  assert.equal(t.champion,t.final.b);
  assert.equal(t.matches.filter(m=>m.resolved).length,27);
});

function played(count){
  const e=create();
  for(let i=0;i<count;i++){
    const match=rules.bracket(e.teams,e.sheets).matches[i];
    tournament.update(e,catalog,'admin',request(match));
  }
  return e;
}
function correction(e,scores,penalties=null,id='de-w0-0'){
  const sheet=e.sheets[id];
  const m=rules.bracket(e.teams,e.sheets).matches.find(match=>match.id===id);
  const final=rules.result(scores,penalties,sheet.sides,rules.requiresPair(m,sheet));
  return {id,type:'correct',sides:sheet.sides,version:sheet.version,players:sheet.lineups,
    scores,penalties,confirmChanges:rules.impact(e,id,final)};
}
test('corregir tanteos conserva los demás resultados y registra ambas versiones solo para la Comisión',()=>{
  const e=played(27),before=structuredClone(e.sheets);
  const change=correction(e,[...split,[4,2]]);
  assert.deepEqual(change.confirmChanges,[]);
  assert.throws(()=>tournament.update(e,catalog,'1',change),{status:403});
  assert.throws(()=>tournament.update(e,catalog,'admin',{...change,players:[[],[]]}),/tres individuales/);
  assert.throws(()=>tournament.update(e,catalog,'admin',correction(e,sweep)),/Modificá/);
  tournament.update(e,catalog,'admin',change);
  assert.throws(()=>tournament.update(e,catalog,'admin',change),{status:409});
  assert.equal(e.history.length,1);
  assert.deepEqual(e.history[0].previous,before[change.id]);
  assert.deepEqual(e.history[0].corrected.final.points,[3,1]);
  assert.equal(tournament.view(e,catalog,'1').history,undefined);
  for(const id of Object.keys(before))if(id!==change.id)assert.deepEqual(e.sheets[id],before[id]);
});
test('corregir un individual y una pareja sin cambiar el marcador conserva toda la grilla',()=>{
  const e=played(27),id='de-w0-0';
  tournament.update(e,catalog,'admin',correction(e,[...split,[4,3]]));
  const before=structuredClone(e.sheets);
  const change=structuredClone(correction(e,[...split,[4,3]]));
  change.players[0][0]='7';
  change.players[1][4]='106';
  tournament.update(e,catalog,'admin',change);
  assert.equal(e.sheets[id].names[0][0],catalog[0].players[6].nombre);
  assert.equal(e.sheets[id].names[1][4],catalog[1].players[5].nombre);
  assert.deepEqual(e.sheets[id].final,before[id].final);
  assert.deepEqual(e.history.at(-1).previous,before[id]);
  assert.deepEqual(e.history.at(-1).archived,[]);
  for(const key of Object.keys(before))if(key!==id)assert.deepEqual(e.sheets[key],before[key]);
  const swap=structuredClone(correction(e,[...split,[4,3]]));
  swap.players[0]=['4','2','3','7','5'];
  tournament.update(e,catalog,'admin',swap);
  assert.equal(e.sheets[id].names[0][3],catalog[0].players[6].nombre);
  assert.equal(e.history.at(-1).previous.lineups[0][0],'7');
});
test('el servidor rechaza reemplazos duplicados, inactivos, incompletos o de otro equipo',()=>{
  const e=played(1),before=structuredClone(e);
  for(const id of ['3','102','999','','6']){
    const change=structuredClone(correction(e,sweep));
    const active=structuredClone(catalog);
    active[0].players=active[0].players.slice(0,5);
    change.players[0][0]=id;
    assert.throws(()=>tournament.update(e,active,'admin',change),{status:422});
    assert.deepEqual(e,before);
  }
  const change=structuredClone(correction(e,sweep));
  change.players[0][0]='6';
  assert.throws(()=>tournament.update(e,catalog,'1',change),{status:403});
  const current=structuredClone(catalog);
  current[0].players=current[0].players.filter(p=>p.id!=='5');
  tournament.update(e,current,'admin',change);
  assert.equal(e.sheets[change.id].names[0][4],before.sheets[change.id].names[0][4]);
});
test('cambiar el ganador exige confirmar toda la cadena y respeta las otras llaves',()=>{
  const e=played(27),snapshot=structuredClone(e);
  const change=correction(e,tied,'2');
  const affected=change.confirmChanges.map(c=>c.id);
  for(const id of ['de-w1-0','de-l0-0','mx-k2-0'])assert(affected.includes(id));
  assert(!affected.includes('de-w1-2'));
  assert.throws(()=>tournament.update(e,catalog,'admin',{...change,confirmChanges:[]}),{status:409});
  assert.deepEqual(e,snapshot);
  tournament.update(e,catalog,'admin',change);
  assert.equal(rules.bracket(e.teams,e.sheets).champion,null);
  assert.deepEqual(e.history[0].archived.map(x=>x.id),affected);
  for(const id of Object.keys(snapshot.sheets)){
    if(affected.includes(id))assert.equal(e.sheets[id],undefined);
    else if(id!==change.id)assert.deepEqual(e.sheets[id],snapshot.sheets[id]);
  }
  const redo=correction(e,tied,'1');
  tournament.update(e,catalog,'admin',redo);
  const next=request({id:'de-w1-0',a:'1',b:'3'});
  assert.throws(()=>tournament.update(e,catalog,'admin',{...next,version:1}),{status:409});
  tournament.update(e,catalog,'admin',{...next,version:e.cleared[next.id]});
  assert.equal(e.history.length,2);
});
test('una planilla posterior modificada durante la revisión invalida la confirmación',()=>{
  const e=played(8);
  const change=correction(e,tied,'2');
  const draft={...request({id:'de-l0-0',a:'2',b:'4'}),type:'save'};
  tournament.update(e,catalog,'admin',draft);
  assert.throws(()=>tournament.update(e,catalog,'admin',change),{status:409});
  assert(e.sheets[draft.id]);
  tournament.update(e,catalog,'admin',correction(e,tied,'2'));
  assert(!e.sheets[draft.id]);
  assert.equal(e.history[0].archived[0].sheet.final,undefined);
});
test('corregir los penales de la final cambia al campeón, sin alterar los 26 cruces previos',()=>{
  const e=played(27);
  const f=rules.bracket(e.teams,e.sheets).final;
  tournament.update(e,catalog,'admin',correction(e,tied,f.a,f.id));
  tournament.update(e,catalog,'admin',correction(e,tied,f.b,f.id));
  const tree=rules.bracket(e.teams,e.sheets);
  assert.equal(tree.champion,f.b);
  assert.deepEqual(tree.final.score,[2,2]);
  assert.equal(Object.keys(e.sheets).length,27);
});
test('Torneos excluye los borradores, los suplentes y la pareja que no jugó un 3-0',()=>{
  const event=create();
  tournament.update(event,catalog,'admin',{...request(),type:'save'});
  assert.deepEqual(tournament.playerHistory(event,1),[]);
  tournament.update(event,catalog,'admin',{...request(),version:1});
  for(const id of [4,5,104,105,6,106,999])assert.deepEqual(tournament.playerHistory(event,id),[]);
  const home=tournament.playerHistory(event,1)[0].games[0];
  assert.equal(home.type,'individual');
  assert.equal(home.won,true);
  assert.deepEqual(home.score,[5,4]);
  assert.deepEqual(home.opponents,[catalog[1].players[0].nombre]);
  assert.equal(home.validatedAt,event.sheets['de-w0-0'].validatedAt);
  const away=tournament.playerHistory(event,'101')[0].games[0];
  assert.equal(away.won,false);
  assert.deepEqual(away.score,[4,5]);
  assert.deepEqual(away.teamScore,[0,3]);
});
test('Torneos muestra una pareja por integrante y separa el resultado del partido del de los penales',()=>{
  const event=create();
  tournament.update(event,catalog,'admin',{...request(),scores:tied,penalties:'1'});
  for(const id of [4,5,104,105]){
    const games=tournament.playerHistory(event,id)[0].games;
    assert.equal(games.length,1);
    assert.equal(games[0].type,'pair');
    assert.equal(games[0].penalties,'Equipo 1');
    assert.equal(games[0].won,id>100);
    assert.deepEqual(games[0].score,id>100?[4,2]:[2,4]);
    assert.equal(games[0].partner,catalog[id>100?1:0].players[id%100===4?4:3].nombre);
    assert.deepEqual(games[0].opponents,catalog[id>100?0:1].players.slice(3,5).map(p=>p.nombre));
  }
});
test('Torneos usa la identidad vigente por puesto y retira los cruces archivados',async()=>{
  const event=played(9);
  const store={query:async(sql,args)=>{
    if(sql.includes('FROM torneo_inscripciones'))return {rows:[]};
    assert.match(sql,/FROM verano_equipos/);
    assert.deepEqual(args,['verano-tercera']);
    return {rows:[event]};
  }};
  const games=async id=>(await getPlayerTournaments(store,id))[0]?.games||[];
  assert.equal((await games(1)).length,2);
  const change=structuredClone(correction(event,[[5,2],[5,1],[5,3]]));
  const timestamp=event.sheets[change.id].validatedAt;
  change.players[0][0]='6';
  tournament.update(event,catalog,'admin',change);
  assert.equal((await games(1)).length,1);
  assert.equal((await games(6)).length,1);
  assert.equal((await games(6))[0].validatedAt,timestamp);
  assert.deepEqual((await games(6))[0].score,[5,2]);
  assert.deepEqual((await games(101))[0].opponents,[catalog[0].players[5].nombre]);
  tournament.update(event,catalog,'admin',correction(event,tied,'2'));
  assert.equal((await games(1)).length,0);
  assert.equal((await games(6)).length,1);
  assert.equal((await games(201)).length,1);
  assert.equal((await games(4)).length,1);
  assert.equal(await getPlayerTournaments(store,null),null);
  assert.deepEqual(await getPlayerTournaments({query:async()=>{throw {code:'42P01'};}},1),[]);
});
const registrations=require('../../frontend/verano/inscriptos');
const zoneAt=i=>i%2?'oeste-norte':'amba-sur';
const signup={zone:zoneAt(0),type:'add',id:'1',captain:'  Martín   Díaz ',contact:'+54 9 11 0000-0001',paid:false,version:0};
test('Inscripciones. Sin tope de 16, con validación, ediciones y bajas',()=>{
  const list={entries:[],version:0};
  const teams=[...catalog,{id:'17',nombre:'Otro equipo'}];
  const apply=changes=>registrations.update(list,teams,null,{...signup,version:list.version,...changes});
  for(const invalid of [{id:'500'},{captain:'   '},{contact:'abc12345678'},{contact:'45'},{paid:'no'}]){
    assert.throws(()=>apply(invalid));
  }
  apply({});
  assert.equal(list.entries[0].captain,'Martín Díaz');
  assert.throws(()=>apply({}),/ya está inscripto/);
  assert.throws(()=>apply({version:0,type:'edit',paid:true}),/Actualizá/);
  apply({type:'edit',paid:true});
  assert.equal(list.entries[0].paid,true);
  apply({type:'remove'});
  assert.equal(list.entries.length,0);
  for(const id of order)apply({id});
  apply({id:'17'});
  assert.equal(list.entries.length,17);
  assert.deepEqual(registrations.eligible(list,teams),teams);
});
test('Grillas de distintos tamaños. Los libres avanzan sin planilla y sin duplicar clasificados',()=>{
  for(const n of [2,3,4,5,8,9,13,15,16,17,20,24,25,32,33,40,48,56,64,65,99]){
    const teams=Array.from({length:n},(_,i)=>({id:String(i+1),nombre:'Equipo '+(i+1)}));
    const sheets={};
    let tree=rules.bracket(teams,sheets);
    const sizes=tree.groups.map(g=>g.count);
    if(n>2){
      assert.equal(sizes.reduce((a,b)=>a+b),n);
      assert(Math.max(...sizes)<=8 && Math.max(...sizes)-Math.min(...sizes)<=1);
    }
    for(let i=0;!tree.champion && i<3*n;i++){
      const m=tree.matches.find(x=>x.a && x.b && !x.resolved);
      assert(m,'No se pudo completar una grilla de '+n);
      assert.notEqual(m.a,m.b);
      const sides=[m.a,m.b];
      sheets[m.id]={sides,final:rules.result(i%2?sweep:tied,i%2?null:m.b,sides)};
      tree=rules.bracket(teams,sheets);
    }
    assert(tree.champion);
    const qualified=tree.knockout[0].flatMap(m=>[m.a,m.b]).filter(Boolean);
    assert.equal(qualified.length,new Set(qualified).size);
    assert.equal(qualified.length,n<=4?2:Math.ceil(n/8)*4);
    assert(tree.matches.every(m=>m.resolved && (!!sheets[m.id]!==!!m.bye)));
  }
});
async function apiFixture(t){
  const store=new Map();
  const client={release(){}, async query(sql,args) {
    if(sql.includes('SELECT mesas_habilitadas'))return {rows:[{mesas_habilitadas:['arriba-1','abajo-1']}]};
    if(sql.includes('FROM torneo_organizadores'))return {rows:args[1]==='5-de-verano' && [12,13].includes(args[0])
      ? [{must_change_password:args[0]===13}] : []};
    if(sql.includes('FROM equipos e'))return {rows:catalog.flatMap(team=>team.players.map(p=>({
      team:team.id,display_name:team.nombre,slug_uid:'equipo'+team.id,player:p.id,nombre:p.nombre,
      captain:' Capitán '+team.id+' ',phone:'Ubicación de la sala',activo:team.id!=='16'
    })))};
    if(sql.startsWith('DELETE FROM verano_equipos WHERE torneo=$1')){store.delete(args[0]);return {rows:[]};}
    if(sql.includes('SELECT datos'))return {rows:store.has(args[0])?[{datos:JSON.parse(store.get(args[0]))}]:[]};
    if(sql.startsWith('INSERT')||sql.startsWith('UPDATE')){
      if(!sql.includes('DO NOTHING')||!store.has(args[0]))store.set(args[0],args[1]);
    }
    return {rows:[]};
  }};
  const old=process.env.JWT_SECRET;
  process.env.JWT_SECRET=require('node:crypto').randomBytes(32).toString('hex');
  const app=express();app.use(express.json(),routes({connect:async()=>client}));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>{server.close();if(old===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=old;});
  await new Promise(resolve=>server.once('listening',resolve));
  const call=async(user,body,path='/')=>{
    const headers={'Content-Type':'application/json'};
    if(user)headers.Authorization='Bearer '+jwt.sign(user,process.env.JWT_SECRET);
    const response=await fetch('http://127.0.0.1:'+server.address().port+path,{headers,method:body?'POST':'GET',body:JSON.stringify(body)});
    return {status:response.status,data:await response.json()};
  };
  const admin={role:'admin'},team={role:'team',slug:'equipo1',teamId:1};
  return {call,admin,team,store};
}
test('Inscripciones. Contactos privados, grilla de inscriptos y pago posterior',async t=>{
  const {call,admin,team}=await apiFixture(t);
  const submit=(body,user=admin)=>call(user,body,'/inscripciones');
  assert.equal((await submit(undefined,null)).status,401);
  assert.equal((await submit(undefined,team)).status,403);
  assert.equal((await submit(signup,team)).status,403);
  const options=(await submit()).data.options;
  assert.equal(options.length,16);
  assert.deepEqual(options[0],{id:'1',nombre:'Equipo 1',captain:'Capitán 1',active:true});
  assert.equal(options[15].active,false);
  for(const [version,id] of order.entries()){
    const response=await submit({...signup,id,version,zone:zoneAt(version)});
    assert.equal(response.status,200);
    assert.equal(response.data.entries.length,version+1);
    if(version===0){
      assert.equal((await call(admin)).data.catalog.length,1);
      assert.equal((await call(admin,{type:'create',order})).status,409);
    }
  }
  assert.equal((await call(admin,{type:'create',order})).status,200);
  assert.equal((await submit()).data.drawn,true);
  assert.equal((await submit({id:'1',type:'remove',version:16})).status,409);
  assert.equal((await submit({...signup,version:16,type:'edit',paid:true})).status,200);
  assert.equal((await submit()).data.entries[0].paid,true);
  assert.equal((await submit()).data.entries[0].captain,'Martín Díaz');
  assert.equal((await submit()).data.options[0].captain,'Capitán 1');
  for(const user of [admin,team]){
    assert.doesNotMatch(JSON.stringify((await call(user)).data),/contact|paid|captain|0000-0001/);
  }
});
test('API con almacén de prueba. Solo la Comisión puede guardar y validar',async t=>{
  const {call,admin,team,store}=await apiFixture(t);
  assert.equal((await call()).status,401);
  assert.equal((await call(admin)).data.catalog.length,0);
  for(const [version,id] of order.entries())await call(admin,{...signup,id,version,zone:zoneAt(version)},'/inscripciones');
  assert.equal((await call(team,{type:'create',order})).status,403);
  assert.equal((await call(admin,{type:'create',order})).status,200);
  assert.equal((await call(admin,{type:'create',order})).status,409);
  assert.equal((await call(team,request())).status,403);
  assert.equal((await call(admin,{...request(),type:'save'})).status,200);
  assert.equal((await call(admin,request())).status,409);
  assert.equal((await call(admin,{...request(),version:1})).status,200);
  const saved=(await call(team)).data;
  assert.deepEqual(saved.sheets['de-w0-0'].final.points,[3,0]);
  assert.equal(saved.teams[0].players.length,0);
  const change=correction(JSON.parse(store.get('verano-tercera')),tied,'2');
  assert.equal((await call(team,change)).status,403);
  assert.equal((await call(admin,change)).status,200);
  assert.equal((await call(admin)).data.history.length,1);
  assert.equal((await call(team)).data.history,undefined);
  assert.equal((await call(team)).data.sheets[change.id].final.winner,'2');
});
test('5 de VERANO comparte la gestión con Administración y excluye a los demás organizadores',async t=>{
  const {call,admin,store}=await apiFixture(t);
  const org={role:'torneo',torneoOrganizadorId:12,slug:'5-de-verano'};
  const path='/inscripciones';
  for(const bad of [{...org,slug:'otro'},{...org,torneoOrganizadorId:71},{...org,torneoOrganizadorId:13}]){
    assert.equal((await call(bad)).status,403);
    assert.equal((await call(bad,signup,path)).status,403);
  }
  assert.equal((await call({...org,torneoOrganizadorId:13,impersonatedBy:'admin'},undefined,path)).status,200);
  const ids=order.slice(0,14);
  for(const [version,id] of ids.entries()){
    assert.equal((await call(org,{...signup,id,version,zone:zoneAt(version)},path)).status,200);
  }
  assert.equal((await call(admin,undefined,path)).data.entries.length,14);
  assert.equal((await call(org,{...signup,type:'edit',version:14,paid:true},path)).status,200);
  assert.equal((await call(org,{type:'create',order:rules.drawZones(ids.map((id,i)=>({id,zone:zoneAt(i)})))})).status,200);
  const e=JSON.parse(store.get('verano-tercera'));
  const m=rules.bracket(e.teams,{}).matches.find(m=>m.a&&m.b);
  const a=request(m);
  assert.equal((await call(org,a)).status,200);
  const change=correction(JSON.parse(store.get('verano-tercera')),tied,m.b,m.id);
  assert.equal((await call(org,change)).status,200);
  assert.equal((await call(admin)).data.sheets[m.id].final.winner,m.b);
});

test('Mesas de Verano: permisos, disponibilidad por piso, conflictos y liberación',async t=>{
  const {call,admin,team,store}=await apiFixture(t);
  store.set('verano-tercera',JSON.stringify(create()));
  const organizer={role:'torneo',slug:'5-de-verano',torneoOrganizadorId:12};
  const first={type:'mesa',id:'de-w0-0',sides:['1','2'],previous:'',piso:'arriba',mesa:1};
  const other={...first,id:'de-w0-1',sides:['3','4']};
  assert.equal((await call(team,first)).status,403);
  assert.equal((await call(admin,{...first,piso:'abajo',mesa:7})).status,422);
  assert.equal((await call(admin,{...first,mesa:2})).status,409);
  assert.equal((await call(admin,{...first,sides:other.sides})).status,409);
  const saved=await call(organizer,first);
  assert.equal(saved.status,200);
  assert.deepEqual(saved.data.enabledTables,['arriba-1','abajo-1']);
  assert.equal((await call(team)).data.mesas[first.id][0].mesa,1);
  assert.equal((await call(admin,other)).status,409);
  assert.equal((await call(admin,{...other,piso:'abajo'})).status,200);
  assert.equal((await call(admin,{...other,piso:null,mesa:null})).status,409);
  assert.equal((await call(admin,{...other,previous:'abajo-1',piso:null,mesa:null})).status,200);
  assert.equal((await call(admin,{...request(),type:'save'})).data.mesas[first.id][0].mesa,1);
  assert.deepEqual((await call(admin,{...request(),version:1})).data.mesas,{});
  assert.equal((await call(admin,first)).status,409);
  assert.equal((await call(admin,other)).status,200);
});

test('Una corrección libera solo las mesas cuyos rivales cambiaron',()=>{
  const e=create();
  const update=action=>tournament.update(e,catalog,'admin',action);
  for(const m of rules.bracket(e.teams,e.sheets).matches.filter(m=>m.a && m.b))update(request(m));
  const tree=rules.bracket(e.teams,e.sheets);
  for(const [i,id] of ['de-w1-0','de-w1-2'].entries()){
    const m=tree.matches.find(match=>match.id===id);
    update({type:'mesa',id,sides:[m.a,m.b],previous:'',mesa:i+1,piso:'arriba'});
  }
  update(correction(e,tied,'2'));
  assert.deepEqual(Object.keys(e.mesas),['de-w1-2']);
});

test('Tres individuales independientes, sin duplicar mesas y compatibles con reservas anteriores',()=>{
  const e=create(),id='de-w0-0';
  e.mesas={[id]:{a:'1',b:'2',mesa:1,piso:'arriba'}};
  const assign=(slot,mesa,piso='arriba',previous='')=>tournament.update(e,catalog,'admin',
    {type:'mesa',id,sides:['1','2'],slot,mesa,piso,previous});
  const read=()=>tournament.view(e,catalog,'1').mesas[id]?.map(t=>t?.mesa);
  assert.deepEqual(read(),[1,undefined,undefined]);
  assert.throws(()=>assign(1,1),{status:409});
  assign(1,2);
  assign(2,3,'abajo');
  assert.deepEqual(read(),[1,2,3]);
  for(const slot of [-1,3,1.5,null])assert.throws(()=>assign(slot,4),{status:422});
  assert.throws(()=>assign(1,4),{status:409});
  assert.throws(()=>tournament.update(e,catalog,'admin',{type:'mesa',id:'de-w0-1',sides:['3','4'],slot:0,mesa:3,piso:'abajo',previous:''}),{status:409});
  assign(1,null,null,'arriba-2');
  assert.deepEqual(read(),[1,undefined,3]);
  assign(1,4);
  tournament.update(e,catalog,'admin',request());
  assert.equal(read(),undefined);
});

test('El reloj arranca con tres mesas y conserva inicio y fin al liberar, validar y corregir',()=>{
  const e=create(),id='de-w0-0';
  const assign=(slot,release=false)=>tournament.update(e,catalog,'admin',{
    type:'mesa',id,sides:['1','2'],slot,mesa:release?null:slot+1,piso:release?null:'arriba',
    previous:release?'arriba-'+(slot+1):''
  });
  assign(0);assign(1);
  assert.equal(e.startedAt?.[id],undefined);
  assign(2);
  assert.ok(e.startedAt[id]);
  const start=e.startedAt[id]='2026-01-01T00:00:00.000Z';
  assign(1,true);assign(1);
  tournament.update(e,catalog,'admin',request());
  const end=e.sheets[id].validatedAt;
  tournament.update(e,catalog,'admin',correction(e,tied,'2'));
  const view=tournament.view(e,catalog,'1');
  assert.equal(view.startedAt[id],start);
  assert.equal(view.sheets[id].validatedAt,end);
});

test('Cola de Verano: esperan ambos equipos y suben los cruces recién definidos',()=>{
  const queue=e=>rules.pendingMatches(rules.bracket(e.teams,e.sheets),e);
  assert.equal(queue(create()).ready.length,8);
  const first=queue(played(1));
  assert.equal(first.ready.length,7);
  assert.deepEqual(first.waiting.map(r=>r.match.a),['1','2']);
  const e=played(4);
  e.sheets['de-w0-3'].validatedAt='2099-01-01T00:00:00Z';
  const q=queue(e);
  assert.equal(q.waiting.length,0);
  assert.deepEqual(q.ready.slice(0,2).map(r=>r.match.id),['de-w1-1','de-l0-1']);
  assert.deepEqual(queue(played(27)),{ready:[],waiting:[]});
});
test('Cola de Verano: las reservas parciales siguen visibles y los cruces iniciados salen',()=>{
  const e=create(),id='de-w0-0';
  const visible=()=>rules.pendingMatches(rules.bracket(e.teams,e.sheets),tournament.view(e,catalog,'admin')).ready.some(r=>r.match.id===id);
  for(let slot=0;slot<3;slot++){
    assert.ok(visible());
    tournament.update(e,catalog,'admin',{type:'mesa',id,sides:['1','2'],slot,mesa:slot+1,piso:'arriba',previous:''});
  }
  assert.ok(!visible());
  tournament.update(e,catalog,'admin',{type:'mesa',id,sides:['1','2'],slot:0,mesa:null,piso:null,previous:'arriba-1'});
  assert.ok(!visible());
});

test('Un 3–0 en cualquiera de los dos sentidos admite solo tres individuales por lado',()=>{
  for(const scores of [sweep,sweep.map(([a,b])=>[b,a])]){
    const e=create(),r=request();
    r.scores=scores;
    r.players=r.players.map(ids=>ids.slice(0,3));
    tournament.update(e,catalog,'admin',r);
    assert.deepEqual(e.sheets[r.id].lineups,r.players);
    assert.equal(e.sheets[r.id].final.winner,scores[0][0]===5?'1':'2');
    assert.deepEqual(tournament.playerHistory(e,'4'),[]);
    const change=correction(e,byTriangles);
    assert.throws(()=>tournament.update(e,catalog,'admin',change),/pareja/);
    change.players=request().players;
    tournament.update(e,catalog,'admin',change);
    assert.equal(e.sheets[r.id].names[0].length,5);
  }
});
test('Los casilleros vacíos de pareja solo se admiten con tres individuales ganados',()=>{
  const r=request(),e=create();
  r.players=r.players.map(ids=>[...ids.slice(0,3),'','']);
  for(const scores of [split,byTriangles,[[5,0],[5,0],[null,null]]]){
    assert.throws(()=>tournament.update(e,catalog,'admin',{...r,scores}),/pareja/);
  }
  for(const bad of ['','1','999']){
    const invalid=structuredClone(r);
    invalid.players[0][2]=bad;
    assert.throws(()=>tournament.update(e,catalog,'admin',invalid));
  }
  tournament.update(e,catalog,'admin',r);
  assert.deepEqual(e.sheets[r.id].names.map(row=>row.length),[3,3]);
});

test('Clasificación y eliminación directa requieren cuatro partidos, aun con tres individuales ganados',()=>{
  const e=played(16),tree=rules.bracket(e.teams,e.sheets);
  assert.equal(tree.matches.filter(m=>m.tableCount===3).length,16);
  assert.ok(tree.groups.every(g=>g.recovery.every(m=>m.tableCount===4)));
  assert.ok(tree.knockout.flat().every(m=>m.tableCount===4));
  const m=tree.groups[0].recovery[0],r=request(m);
  const update=a=>tournament.update(e,catalog,'admin',a);
  assert.throws(()=>update({...r,scores:sweep}),/pareja/);
  assert.throws(()=>update({...r,players:r.players.map(ids=>ids.slice(0,3))}),/pareja/);
  const partial=[[null,null],[null,null],[null,null],[4,1]];
  assert.deepEqual(rules.summary(partial,true).points,[1,0]);
  update({...r,type:'save',scores:partial});
  update({...r,version:1});
  assert.deepEqual(e.sheets[m.id].final.points,[4,0]);
  assert.equal(tournament.playerHistory(e,r.players[0][3])[0].games[0].type,'pair');
  update(correction(e,[...sweep,[1,4]],null,m.id));
  assert.deepEqual(e.sheets[m.id].final.points,[3,1]);
  assert.deepEqual(rules.result(r.scores.map(([a,b])=>[b,a]),null,r.sides,true).points,[0,4]);
  assert.equal(rules.result(byTriangles,null,r.sides,true).winner,m.a);
  assert.equal(rules.result(tied,m.b,r.sides,true).winner,m.b);
});
test('La cuarta mesa se reserva para la pareja y dispara el reloj desde Clasificación',()=>{
  const e=played(16),tree=rules.bracket(e.teams,e.sheets);
  const [a,b]=tree.groups[0].recovery;
  const assign=(m,slot,mesa)=>tournament.update(e,catalog,'admin',{type:'mesa',id:m.id,
    sides:[m.a,m.b],slot,mesa,piso:'arriba',previous:''});
  const ready=()=>rules.pendingMatches(tree,tournament.view(e,catalog,'admin')).ready.some(r=>r.match.id===a.id);
  for(let i=0;i<3;i++)assign(a,i,i+1);
  assert.ok(ready());
  assert.equal(e.startedAt?.[a.id],undefined);
  assert.throws(()=>assign(a,4,5),{status:422});
  assign(a,3,4);
  assert.ok(e.startedAt[a.id]);
  assert.ok(!ready());
  assert.throws(()=>assign(b,0,4),{status:409});
  tournament.update(e,catalog,'admin',request(a));
  assign(b,3,4);
  assert.equal(e.startedAt[b.id],undefined);
});

test('Se puede corregir un 3–0 de Clasificación anterior sin inventar una pareja',()=>{
  const e=played(16),m=rules.bracket(e.teams,e.sheets).groups[0].recovery[0];
  const r=request(m),players=r.players.map(ids=>ids.slice(0,3));
  e.sheets[m.id]={...rules.formation(players,r.sides.map(id=>catalog.find(t=>t.id===id)),undefined,sweep),
    sides:r.sides,scores:sweep,final:rules.result(sweep,null,r.sides),version:1};
  tournament.update(e,catalog,'admin',correction(e,[[5,0],[5,0],[5,0]],null,m.id));
  assert.deepEqual(e.sheets[m.id].final.points,[3,0]);
});

test('Vaciar exige confirmación y revisión vigente, conserva sorteo y elimina todo el historial',async t=>{
  const {call,admin,team,store}=await apiFixture(t);
  const e=played(27),original=structuredClone(e.teams);
  tournament.update(e,catalog,'admin',correction(e,tied,'2'));
  store.set('verano-tercera',JSON.stringify(e));
  store.set('verano-tercera:inscripciones',JSON.stringify({version:1,entries:[{id:'1',paid:true}]}));
  const registrations=store.get('verano-tercera:inscripciones');
  const action={type:'reset',revision:e.revision,confirm:true};
  assert.equal((await call(team,action)).status,403);
  assert.equal((await call(admin,{...action,confirm:false})).status,422);
  assert.equal((await call(admin,{...action,revision:0})).status,409);
  assert.deepEqual(JSON.parse(store.get('verano-tercera')),e);
  const result=await call({role:'torneo',slug:'5-de-verano',torneoOrganizadorId:12},action);
  assert.equal(result.status,200);
  const clean=JSON.parse(store.get('verano-tercera'));
  assert.deepEqual(clean.teams,original);
  assert.deepEqual(clean.sheets,{});
  assert.equal(clean.history,undefined);
  assert.deepEqual(tournament.playerHistory(clean,'1'),[]);
  assert.equal(store.get('verano-tercera:inscripciones'),registrations);
  assert.equal((await call(admin,action)).status,409);
  assert.equal((await call(admin,request())).status,409);
  const version=clean.cleared[request().id];
  assert.equal((await call(admin,{...request(),version})).status,200);
});
test('Vaciar reinicia mesas, tiempos y borradores y rechaza operaciones anteriores',()=>{
  const e=create(),update=a=>tournament.update(e,catalog,'admin',a);
  const r=request(),a={type:'mesa',id:r.id,sides:r.sides,previous:'',piso:'arriba',mesa:1,slot:0};
  for(let i=0;i<3;i++)update({...a,slot:i,mesa:i+1});
  update({...r,type:'save'});
  assert.ok(e.startedAt[r.id]);
  update({type:'reset',confirm:true,revision:e.revision});
  assert.equal(e.mesas,undefined);
  assert.equal(e.startedAt,undefined);
  assert.deepEqual(e.sheets,{});
  assert.equal(rules.pendingMatches(rules.bracket(e.teams,e.sheets),e).ready.length,8);
  assert.throws(()=>update(a),{status:409});
  update({...a,resetRevision:e.resetRevision});
});

test('Inscripciones: seña del 50 %, pago completo y vuelta a pendiente después del sorteo',async t=>{
  const {call,admin,team}=await apiFixture(t);
  const submit=body=>call(admin,body,'/inscripciones');
  assert.equal((await submit({...signup,paid:'deposit'})).status,200);
  await submit({...signup,id:'2',version:1,paid:true,zone:zoneAt(1)});
  const list=(await submit()).data;
  assert.equal(list.entries[0].paid,false);
  assert.equal(list.entries[0].deposit50,true);
  assert.equal(list.entries[1].paid,true);
  assert.equal((await call(admin,{type:'create',order:['1','2']})).status,200);
  assert.doesNotMatch(JSON.stringify((await call(team)).data),/deposit50|paid/);
  const change={...signup,type:'edit',version:2};
  assert.equal((await submit({...change,paid:'25%'})).status,422);
  const full=(await submit({...change,paid:true})).data.entries[0];
  assert.equal(full.paid,true);
  assert.equal(full.deposit50,undefined);
  assert.equal((await submit({...change,paid:'deposit'})).status,409);
  assert.equal((await submit({...change,version:3,paid:'deposit'})).data.entries[0].deposit50,true);
  const pending=(await submit({...change,version:4})).data.entries[0];
  assert.equal(pending.paid,false);
  assert.equal(pending.deposit50,undefined);
});

test('Cancelar sorteo reabre las bajas, conserva pagos y protege el sorteo nuevo',async t=>{
  const {call,admin,team,store}=await apiFixture(t);
  const submit=body=>call(admin,body,'/inscripciones');
  const org={role:'torneo',slug:'5-de-verano',torneoOrganizadorId:12};
  for(const [version,paid] of ['deposit',true,false,false].entries())
    assert.equal((await submit({...signup,id:String(version+1),version,paid,zone:zoneAt(version)})).status,200);
  const entries=(await submit()).data.entries;
  const create={type:'create',order:['1','2','3','4']};
  assert.equal((await call(admin,create)).status,200);
  const cancel={type:'cancelDraw',confirm:true,revision:0,drawEpoch:0};
  assert.equal((await call(team,cancel)).status,403);
  assert.equal((await call(admin,{...cancel,confirm:false})).status,422);
  assert.equal((await call(org,{...cancel,revision:1})).status,409);
  assert.equal((await submit()).data.drawn,true);
  const result=await call(org,cancel);
  assert.equal(result.status,200);
  assert.equal(result.data.drawEpoch,1);
  assert.equal(store.has('verano-tercera'),false);
  const list=(await submit()).data;
  assert.deepEqual(list.entries,entries);
  assert.equal(list.drawn,false);
  assert.equal((await submit({type:'remove',version:list.version,id:'3'})).status,200);
  assert.equal((await submit({type:'remove',version:list.version+1,id:'4'})).status,200);
  const redraw={...create,order:['1','2']};
  assert.equal((await call(admin,redraw)).status,409);
  assert.equal((await call(admin,{...redraw,drawEpoch:1})).status,200);
  assert.equal((await call(admin,cancel)).status,409);
  const sheet={...request(),id:'mx-k0-0',scores:byTriangles};
  assert.equal((await call(admin,sheet)).status,409);
  assert.equal((await call(admin,{...sheet,drawEpoch:1})).status,200);
  assert.equal((await call(admin,{...cancel,drawEpoch:1})).status,409);
  assert.equal((await call(admin,{...cancel,drawEpoch:1,revision:1})).status,200);
  assert.deepEqual((await submit()).data.entries,entries.slice(0,2));
});

test('Sorteo por zonas: la distribución respeta la primera ronda, incluso con libres',()=>{
  for(let n=2;n<=66;n+=2){
    const teams=Array.from({length:n},(_,i)=>({id:String(i+1),zone:zoneAt(i)}));
    const ids=rules.drawZones(teams);
    rules.checkZones(teams,ids);
    const tree=rules.bracket(ids.map(id=>teams[Number(id)-1]),{});
    for(const m of tree.groups.flatMap(g=>g.initial)){
      if(m.a && m.b)assert.notEqual(teams[m.a-1].zone,teams[m.b-1].zone);
    }
  }
  assert.equal(rules.zoneLayout(16).length,2);
  assert.deepEqual(rules.zoneLayout(16)[1],[[8,9],[10,11],[12,13],[14,15]]);
});
test('Zona obligatoria, inscripciones anteriores sin zona y rechazo de cruces incorrectos',async t=>{
  const {call,admin,store}=await apiFixture(t);
  const submit=body=>call(admin,body,'/inscripciones');
  assert.equal((await submit({...signup,zone:undefined})).status,422);
  assert.equal((await submit({...signup,zone:'otra'})).status,422);
  for(const [version,id] of order.slice(0,4).entries())await submit({...signup,id,version});
  const draw={type:'create',order:order.slice(0,4)};
  assert.equal((await call(admin,draw)).status,422);
  const list=JSON.parse(store.get('verano-tercera:inscripciones'));
  delete list.entries[1].zone;
  store.set('verano-tercera:inscripciones',JSON.stringify(list));
  assert.equal((await call(admin,draw)).status,422);
  for(const [i,id] of ['2','4'].entries())await submit({...signup,type:'edit',id,version:4+i,zone:zoneAt(1)});
  assert.equal((await call(admin,{...draw,order:['1','3','2','4']})).status,409);
  assert.equal((await call(admin,draw)).status,200);
  assert.equal((await submit()).data.draw.revision,0);
});
