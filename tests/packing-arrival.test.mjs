import test from 'node:test';
import assert from 'node:assert/strict';
import {addCatalogItems,addCustomItem,createInitialState,getActiveTrip,setItemStatus,validateState} from '../docs/core.mjs';
import {applyScenarioItems} from '../docs/scenarios.mjs';
import * as journey from '../docs/journey.mjs';

const result=(before,next,origin='pack')=>journey.packingAdditions(getActiveTrip(before),getActiveTrip(next),origin);

test('从空的出发检查去装备库，只补雪票检查时直接定位该行',()=>{
  const before=createInitialState();
  const next=addCatalogItems(before,['booking-check'],{remember:true});
  const check=getActiveTrip(next).items.find(i=>i.templateKey==='booking-check');
  assert.deepEqual(result(before,next,'checks'),{first:check.id,other:null,gear:0,checks:1});
  assert.equal(result(before,next).first,check.id);
});

test('混选时优先原阶段，保留另一组入口；已在清单的项目不计入',()=>{
  const before=addCatalogItems(createInitialState(),['camera-power-check']);
  const snapshot=structuredClone(before);
  const next=applyScenarioItems(before,'camera',['camera-power-check','camera-record-check','camera-card']);
  const id=key=>getActiveTrip(next).items.find(i=>i.templateKey===key).id;
  const gear=id('camera-card'),check=id('camera-record-check');
  assert.deepEqual(result(before,next,'checks'),{first:check,other:gear,gear:1,checks:1});
  assert.deepEqual(result(before,next,'rental'),{first:gear,other:check,gear:1,checks:1});
  assert.deepEqual(before,snapshot);
  assert.equal(validateState(next),true);
});

test('满额时只定位实际恢复的检查，不把没加上的装备算进去',()=>{
  const state=addCatalogItems(createInitialState(),['travel-check']);
  const check=getActiveTrip(state).items.find(i=>i.templateKey==='travel-check');
  const before=setItemStatus(state,check.id,'skip');
  const {items}=getActiveTrip(before);
  while(items.length<600)items.push({...items[0],id:'extra-'+items.length});
  const next=addCatalogItems(before,['camera-card','travel-check']);
  assert.deepEqual(result(before,next),{first:check.id,other:null,gear:0,checks:1});
  assert.equal(getActiveTrip(before).items.find(i=>i.id===check.id).status,'skip');
  assert.equal(validateState(next),true);
});

test('只记住提醒不跳转，换行程不能沿用上一次定位',()=>{
  const before=createInitialState();
  const next=addCatalogItems(before,['energy-gel'],{remember:true});
  assert.equal(result(before,next),null);
  const trip=getActiveTrip(before);
  assert.equal(journey.packingAdditions(trip,{...trip,id:'other'}),null);
});

test('手填同名项目按实际保存的类别和状态定位，不重置已确认的检查',()=>{
  const state=addCatalogItems(createInitialState(),['booking-check']);
  const check=getActiveTrip(state).items.find(i=>i.templateKey==='booking-check');
  const before=setItemStatus(state,check.id,'packed');
  const next=addCustomItem(before,{name:check.name,category:'随身',qty:1});
  assert.deepEqual(result(before,next),{first:check.id,other:null,gear:0,checks:1});
  const saved=getActiveTrip(next).items.find(i=>i.id===check.id);
  assert.deepEqual(journey.packingViewFor(saved),{stage:'checks',filter:'ready'});
  assert.deepEqual(journey.packingViewFor({...saved,status:'pending'}),{stage:'checks',filter:'pending'});
  assert.deepEqual(journey.packingViewFor({category:'随身',status:'rental'}),{stage:'rental',filter:'pending'});
});
