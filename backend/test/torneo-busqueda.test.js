const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const sandbox={window:{},module:{exports:{}}};vm.runInNewContext(fs.readFileSync(require.resolve('../../frontend/torneos/grilla-busqueda.js'),'utf8'),sandbox);const {latest,normalize}=sandbox.module.exports;
const m=(id,score=[null,null],winner=null)=>({id,a:'1',b:'2',score,winner,bye:false});
test('Prioriza el partido en juego sobre un resultado anterior',()=>{assert.equal(latest([m('old',[6,2],'1'),m('playing')],{playing:{status:'playing',startedAt:'2026-12-02T10:00:00Z'}},'1').id,'playing');});
test('No salta al futuro pendiente cuando existe un partido terminado',()=>{assert.equal(latest([m('finished',[6,2],'1'),m('future')],{},'1').id,'finished');});
test('El último jugado se determina por hora y no por posición del dibujo',()=>{assert.equal(latest([m('recent',[6,1],'1'),m('earlier',[6,3],'1')],{recent:{endedAt:'2026-12-02T12:00:00Z'},earlier:{endedAt:'2026-12-02T10:00:00Z'}},'1').id,'recent');});
test('Sin horarios históricos prioriza la ronda posterior',()=>{assert.equal(latest([m('group',[6,2],'1'),m('final',[6,2],'1')],{},'1').id,'final');});
test('Ignora los pases WO y acepta búsqueda sin acentos',()=>{assert.equal(latest([{...m('bye'),bye:true}],{},'1'),undefined);assert.equal(normalize(' Damián BENÍTEZ '),'damian benitez');});
