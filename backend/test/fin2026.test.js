const test=require('node:test'),assert=require('node:assert/strict');
const {history}=require('../src/fin2026');
const {categories}=require('../../frontend/estadisticas/resultados.json');
const {calculate}=require('../../frontend/estadisticas/calculos');
for(const [key,data] of Object.entries(categories))test('Fin de Año '+key+' coincide con las estadísticas publicadas',()=>{
 let total=0;
 for(const row of calculate(data,key).rows){
  const event=history([row.id]).find(e=>e.category.toLowerCase()===key);
  assert.equal(event.games.length,row.played);
  assert.equal(event.games.filter(g=>g.won).length,row.won);
  assert.equal(event.games.reduce((n,g)=>n+g.score[0],0),row.for);
  assert.equal(event.games.reduce((n,g)=>n+g.score[1],0),row.against);
  assert.ok(event.games.every(g=>g.opponents[0]));
  total+=event.games.length;
 }
 assert.equal(total,key==='segunda'?110:222);
});
test('Una inscripción en dos categorías conserva ambos historiales',()=>{assert.equal(history(['157']).length,2); assert.deepEqual(history([]),[]);});
