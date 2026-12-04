import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {addAllWardrobeToBoard, addGarmentsToTrip, createInitialState, getActiveTrip, saveBoardOutfit, addOutfitToTrip, validateState} from '../docs/core.mjs';

// Execute the real dialog and its registered submit handler with the real core.
// Only the form/persistence/navigation boundaries are simulated here; browser
// layout, focus and touch still need a separate interactive check.
const app=readFileSync(new URL('../docs/app.mjs',import.meta.url),'utf8');
const start=app.indexOf('function boardOutfitDialog(');
const end=app.indexOf('\nfunction tripDialog(',start);
assert.ok(start>=0&&end>start,'the real board outfit dialog must be present');
const dialogSource=app.slice(start,end);

function fixture(){
 const state=createInitialState();
 const photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1sAAAAASUVORK5CYII=';
 state.wardrobe=[{id:'test-jacket',name:'测试外套',category:'jacket',color:'black',photo,cutout:photo}, {id:'test-pants',name:'测试雪裤',category:'pants',color:'white'}];
 const history=structuredClone(state.trips[0]);
 history.items=history.items.map(item=>({...item,id:`history-${item.id}`}));
 state.trips.push({...history,id:'history-trip',name:'历史测试行程'});
 const result=addAllWardrobeToBoard(state);
 assert.equal(validateState(result),true,'the synthetic input must be a valid saved record');
 return result;
}
function submit(state,ids,{pack=true,saveSucceeds=true}={}){
 let handler,body,saved,message,closed=false;
 const tabs=[],notices=[];
 const form={addEventListener(type,callback){assert.equal(type,'submit');handler=callback;}};
 const context={state,saveBoardOutfit,addOutfitToTrip,getActiveTrip,
  $:selector=>{assert.equal(selector,'#board-outfit-form');return form;},
  showModal:(_title,html)=>{body=html;},garmentVisual:()=>'',esc:value=>value,
  FormData:class{get(key){assert.equal(key,'name');return '回归测试搭配';}has(key){assert.equal(key,'pack');return pack;}},
  toast:value=>notices.push(value),
  save(next,text){saved=next;message=text;return saveSucceeds;},
  closeModal:()=>{closed=true;},setTab:tab=>tabs.push(tab),filter:'all',packingStage:'checks',
 };
 runInNewContext(dialogSource+'\nboardOutfitDialog(selectedIds);',{...context,selectedIds:ids});
 assert.match(body,/name="pack" checked/,'joining the list remains the default');
 assert.equal(typeof handler,'function');
 handler({preventDefault(){},currentTarget:form});
 return {saved,message,closed,tabs,notices};
}

test('保存已加入清单的搭配不误报容量已满，保留已装状态、布局与历史',()=>{
 let state=fixture();
 state=addGarmentsToTrip(state,['test-jacket','test-pants']);
 const trip=getActiveTrip(state);
 const jacket=trip.items.find(item=>item.wardrobeId==='test-jacket');
 jacket.status='packed';jacket.qty=2;jacket.packingLocation='luggage';
 trip.items.find(item=>item.wardrobeId==='test-pants').status='wearing';
 const before=structuredClone(state);
 const result=submit(state,['test-jacket','test-pants']);
 assert.match(result.message,/装备已在本次清单/);
 assert.doesNotMatch(result.message,/已满|未能/);
 assert.equal(result.closed,true);assert.deepEqual(result.tabs,[]);
 assert.deepEqual(result.saved.trips,before.trips);
 assert.deepEqual(result.saved.wardrobe,before.wardrobe);
 assert.deepEqual(result.saved.board,before.board);
 assert.equal(result.saved.outfits.length,before.outfits.length+1);
 assert.equal(validateState(result.saved),true);assert.deepEqual(state,before);
});

test('清单满600项但所选装备已经存在，仍提示已在清单且不重复添加',()=>{
 let state=addGarmentsToTrip(fixture(),['test-jacket']);
 const trip=getActiveTrip(state);
 while(trip.items.length<600)trip.items.push({id:`filler-${trip.items.length}`,name:'测试物品',category:'随身',status:'pending',qty:1,source:'custom'});
 trip.items.find(item=>item.wardrobeId==='test-jacket').status='rental';
 const result=submit(state,['test-jacket']);
 assert.match(result.message,/装备已在本次清单/);assert.doesNotMatch(result.message,/已满/);
 assert.deepEqual(result.saved.trips,state.trips);assert.equal(validateState(result.saved),true);
});

test('部分已有、部分新增时保留已装装备，只把新增或跳过装备设为待核对',()=>{
 const state=addGarmentsToTrip(fixture(),['test-jacket']);
 getActiveTrip(state).items.find(item=>item.wardrobeId==='test-jacket').status='packed';
 const result=submit(state,['test-jacket','test-pants']);
 assert.match(result.message,/装备已加入待核对清单/);assert.deepEqual(result.tabs,['packing']);
 const items=getActiveTrip(result.saved).items;
 assert.equal(items.find(item=>item.wardrobeId==='test-jacket').status,'packed');
 assert.equal(items.filter(item=>item.wardrobeId==='test-jacket').length,1);
 assert.equal(items.find(item=>item.wardrobeId==='test-pants').status,'pending');
 const skipped=structuredClone(result.saved);
 const fullTrip=getActiveTrip(skipped);
 while(fullTrip.items.length<600)fullTrip.items.push({id:`filler-${fullTrip.items.length}`,name:'测试物品',category:'随身',status:'pending',qty:1,source:'custom'});
 getActiveTrip(skipped).items.find(item=>item.wardrobeId==='test-pants').status='skip';
 const restored=submit(skipped,['test-pants']);
 assert.match(restored.message,/装备已加入待核对清单/);
 assert.equal(getActiveTrip(restored.saved).items.length,600);
 assert.equal(getActiveTrip(restored.saved).items.find(item=>item.wardrobeId==='test-pants').status,'pending');
});

test('确实没有容量时仍保存搭配和布局，明确加入失败，不改清单',()=>{
 const state=addGarmentsToTrip(fixture(),['test-jacket']),trip=getActiveTrip(state);
 while(trip.items.length<600)trip.items.push({id:`filler-${trip.items.length}`,name:'测试物品',category:'随身',status:'pending',qty:1,source:'custom'});
 const result=submit(state,['test-jacket','test-pants']);
 assert.match(result.message,/搭配已保存；本次清单已满，未能加入装备/);
 assert.equal(result.closed,true);assert.deepEqual(result.tabs,[]);
 assert.deepEqual(result.saved.trips,state.trips);assert.equal(result.saved.outfits.length,1);
 assert.deepEqual(result.saved.outfits[0].board.pieces.map(piece=>piece.garmentId),['test-jacket','test-pants']);
 assert.equal(validateState(result.saved),true);
});

test('取消同时加入只保存搭配，持久保存失败时保留表单且不跳转',()=>{
 const state=fixture(),before=structuredClone(state);
 const unchecked=submit(state,['test-jacket'],{pack:false});
 assert.equal(unchecked.message,'搭配与布局已保存。');assert.deepEqual(unchecked.saved.trips,state.trips);
 assert.deepEqual(unchecked.tabs,[]);assert.equal(unchecked.closed,true);
 const failed=submit(state,['test-jacket'],{saveSucceeds:false});
 assert.equal(failed.closed,false);assert.deepEqual(failed.tabs,[]);assert.deepEqual(state,before);
});
