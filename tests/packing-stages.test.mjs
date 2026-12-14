import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {getTripReadiness} from '../docs/journey.mjs';
import {getActiveTrip,PACKING_LOCATIONS} from '../docs/core.mjs';

// Exercise the real stage controls and empty states; item markup is irrelevant here.
const app=readFileSync(new URL('../docs/app.mjs',import.meta.url),'utf8');
const source=app.slice(app.indexOf('function renderPacking('),app.indexOf('function renderItem('));
const item=(id,status,category='穿戴')=>({id,status,category});
const ski=item('ski','rental'), boots=item('boots','rental'), poles=item('poles','rental');
const check=item('ticket','pending','出发检查');
function render(items,packingStage='pack',filter='pending',packingGrouping='category'){
 const trip={id:'trip',name:'周末',sport:'ski',items};
 const state={activeTripId:trip.id,trips:[trip]};
 return runInNewContext(source+'\nrenderPacking()',{
  state,getActiveTrip,getTripReadiness,PACKING_LOCATIONS,packingStage,filter,packingGrouping,
  packingFocus:true,icon:()=>'',esc:value=>value,sportIcon:()=>'',sportNames:{},groupIcon:()=>'',
  renderItem:entry=>'row:'+entry.id+';',
 });
}

test('自带、检查和领取队列不重复，全部仍可管理租借，按包时也一致',()=>{
 const items=[ski,boots,poles,item('hat','pending'),item('coat','wearing'),check];
 for(const grouping of ['category','bag']){
  const pack=render(items,'pack','pending',grouping);
  assert.match(pack,/装包<span aria-label="1 项待核对"/);
  assert.match(pack,/到场待取<span aria-label="3 项待核对"/);
  assert.deepEqual(pack.match(/row:\w+;/g),['row:hat;']);
 }
 assert.deepEqual(render(items,'checks').match(/row:\w+;/g),['row:ticket;']);
 assert.deepEqual(render(items,'rental').match(/row:\w+;/g),['row:ski;','row:boots;','row:poles;']);
 assert.match(render(items,'pack','all'),/row:ski;/);
 assert.deepEqual(render(items,'pack','ready').match(/row:\w+;/g),['row:coat;']);
});

test('最后一件自带装备已装不代表已领取，检查和领取均完成才报核对完毕',()=>{
 const packed=item('hat','packed');
 const waiting=render([ski,boots,poles,packed,check]);
 assert.match(waiting,/装包<span aria-label="0 项待核对"/);
 assert.match(waiting,/1 项装备已备，共 4 项，其中 3 项到场待取/);
 assert.match(waiting,/packing-empty.*1 项出发检查.*3 项到场待取/);
 assert.doesNotMatch(waiting,/装备已备齐|本次清单已核对/);
 assert.match(render([ski]),/packing-empty.*1 项到场待取/);
 assert.match(render([item('coat','pending')],'rental'),/packing-empty.*1 项待装.*装包.*···/);
 assert.match(render([packed,check],'rental'),/packing-empty.*1 项出发检查/);
 assert.match(render([packed,item('ski','packed')]),/本次清单已核对/);
});

test('重新核对成功才定位实际待办，保留租借、跳过和其他行程',()=>{
 const resetSource=app.slice(app.indexOf('function resetPacking('),app.indexOf('function showAdditions('));
 function reset(items,confirmed=true,saved=true){
  const history={id:'history',items:[item('old','packed')]};
  const state={activeTripId:'trip',trips:[{id:'trip',items},history]};
  let target;
  runInNewContext(resetSource+'\nresetPacking()',{
   state,getActiveTrip,getTripReadiness,modal:{open:false},confirm:()=>confirmed,
   changeTrip:update=>{
    const trip=structuredClone(getActiveTrip(state));
    update(trip);
    if(saved)state.trips[0]=trip;
    return saved;
   },
   revealItem:(id,row)=>{assert.equal(id,'trip');target=row;},
  });
  assert.equal(history.items[0].status,'packed');
  return {items:getActiveTrip(state).items,target};
 }
 const items=[ski,item('coat','wearing'),item('gloves','skip'),{...check,status:'packed'}];
 assert.deepEqual(reset(items),{items:[ski,item('coat','pending'),items[2],check],target:'coat'});
 assert.equal(reset([ski,items[3]]).target,'ticket');
 assert.equal(reset([ski]).target,'ski');
 assert.deepEqual(reset(items,false),{items,target:undefined});
 assert.deepEqual(reset(items,true,false),{items,target:undefined});
});
