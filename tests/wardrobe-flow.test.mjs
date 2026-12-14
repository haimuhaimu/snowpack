import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import * as core from '../docs/core.mjs';
import {mergeStates} from '../docs/sync-data.mjs';
import {recordBoardChange,createBoardHistory} from '../docs/history.mjs';

const app=readFileSync(new URL('../docs/app.mjs',import.meta.url),'utf8');
function section(start,end){
  const a=app.indexOf('function '+start+'('),b=app.indexOf('function '+end+'(',a);
  assert.ok(a>=0&&b>a);
  return app.slice(a,b);
}
const source=[
  section('save','travelBoard'),section('clone','changeTrip'),
  section('boardOutfitDialog','tripDialog'),section('buildOutfitDialog','saveSuggestion'),
  section('garmentDialog','compressImage').replace(/async\s*$/,''),
].join('\n');

// Run the app's submit handlers and persistence path with an isolated storage
// boundary. Modal messages must reach the form, not the page behind the dialog.
function open(kind,count=2,setup=state=>state){
  const initial=core.createInitialState();
  initial.wardrobe=Array.from({length:count},(_,i)=>({id:'g'+i,name:'外套'+i,category:'jacket',color:'black',photo:''}));
  const state=setup(core.addAllWardrobeToBoard(initial));
  const ids=state.wardrobe.map(g=>g.id);
  let disk=JSON.stringify(state),blocked=false,closed=false,submit,body,focused;
  const error={hidden:true,textContent:'',scrollIntoView(){}};
  const form={
    addEventListener(type,fn){if(type==='submit')submit=fn;},
    querySelector:()=>error,
  };
  const button={focus(){focused=true;},scrollIntoView(){}};
  const fields=new Map([['name','周末那套'],['category','pants'],['color','black']]);
  const ui={
    ...core,createBoardHistory,state,structuredClone,recordBoardChange,boardHistory:createBoardHistory(),
    KEY:'fixture',lastLocalRaw:disk,storageProblem:'',saveProblem:'',cloudSync:null,
    localStorage:{getItem:()=>disk,setItem:(_,value)=>{if(blocked)throw Error('quota');disk=value;}},
    // Convert objects created by the VM back to this realm for plain-object checks.
    validateState:value=>core.validateState(structuredClone(value)),prepareBoard:value=>value,
    mergeStates:(...states)=>mergeStates(...structuredClone(states)),
    wardrobeView:'list',garmentFilter:'jacket',tab:'wardrobe',
    filter:'pending',packingStage:'pack',setTab(){},
    $:s=>s.includes('error')?error:s.includes('edit-garment')?button:form,
    CSS:{escape:id=>id},document:{querySelector:()=>button},render(){},toast(){},
    showModal:(_,html)=>{body=html;},closeModal:()=>{closed=true;},
    categoryIcon:c=>c,esc:s=>s,garmentVisual:()=>'',colorFor:()=>({label:'黑色'}),icon:()=>'',
    FormData:class{get(key){return fields.get(key);}getAll(){return ids;}has(key){return fields.has(key);}},
  };
  runInNewContext(source+'\n'+kind,ui);
  return {
    submit(){submit({preventDefault(){},currentTarget:form});},
    external(next){disk=JSON.stringify(next);},
    block(value){blocked=value;},ids,fields,ui,read:()=>JSON.parse(disk),
    get repairOffered(){return body.includes('name="refreshTrip"');},
    get closed(){return closed;},get focused(){return focused;},
    get feedback(){return body.includes('role="alert"')&&!error.hidden?error.textContent:'';},
  };
}

function withPackedOutfit(state){
  state.wardrobe[1].name=state.wardrobe[0].name;
  Object.assign(state.wardrobe[0],{photo:'data:image/jpeg;base64,YQ==',cutout:'data:image/png;base64,Yg=='});
  state.outfits.push({id:'pair',name:'同名两件',garmentIds:['g0','g1']});
  const next=core.duplicateTrip(core.addOutfitToTrip(state,'pair'));
  Object.assign(linked(next),{qty:2,status:'packed',packingLocation:'backpack'});
  assert.ok(core.validateState(next));
  return next;
}
function linked(state){
  return core.getActiveTrip(state).items.find(item=>item.wardrobeId==='g0');
}

test('衣橱改名、同组换类或跨组换类，仅更新本次对应单品，保存失败后可原样重试',()=>{
  for(const [name,slot,category,status] of [
    ['新外套','jacket','穿戴','packed'],['外套0','pants','穿戴','wearing'],
    ['外套0','camera','拍摄','skip'],['板包','bag','随身','pending'],['双板','skis','滑行装备','rental'],
  ]){
    const f=open('garmentDialog("g0")',2,state=>{
      const next=withPackedOutfit(state);
      linked(next).status=status;
      return next;
    });
    const before=f.read(),expected=f.read();
    assert.equal(f.repairOffered,false);
    f.fields.set('name',name);f.fields.set('category',slot);
    f.block(true);f.submit();
    assert.match(f.feedback,/空间不足/);assert.equal(f.closed,false);
    assert.deepEqual(f.read(),before);assert.deepEqual(f.ui.state,before);
    f.block(false);f.submit();
    Object.assign(expected.wardrobe[0],{name,category:slot});
    Object.assign(linked(expected),{name,category,slot});
    assert.equal(f.closed,true);
    assert.deepEqual(f.read(),expected);
  }
});

test('只改颜色不改写曾用名，切回旧行程也保留原清单',()=>{
  const f=open('garmentDialog("g0")',2,state=>{
    const next=withPackedOutfit(state);
    next.activeTripId=next.trips[0].id;
    linked(next).name='旧行程的名字';
    return next;
  });
  const expected=f.read();
  f.fields.set('name','外套0');f.fields.set('category','jacket');f.fields.set('color','white');
  f.submit();expected.wardrobe[0].color='white';
  assert.deepEqual(f.read(),expected);
});

test('旧版已错位的本次单品可主动修正，不必再次改名或重新装包',()=>{
  const f=open('garmentDialog("g0")',2,state=>{
    const next=withPackedOutfit(state);
    Object.assign(next.wardrobe[0],{name:'运动相机',category:'camera'});
    return next;
  });
  const expected=f.read();
  f.fields.set('name','运动相机');f.fields.set('category','camera');
  assert.equal(f.repairOffered,true);
  f.fields.set('refreshTrip','on');
  f.submit();
  Object.assign(linked(expected),{name:'运动相机',category:'拍摄',slot:'camera'});
  assert.deepEqual(f.read(),expected);
});

test('另一窗口切换行程后拒绝旧窗口的改名，保留输入和两份行程',()=>{
  const f=open('garmentDialog("g0")',2,withPackedOutfit);
  const switched=f.read();
  switched.activeTripId=switched.trips[0].id;
  f.external(switched);f.submit();
  assert.equal(f.closed,false);assert.match(f.feedback,/行程/);
  assert.deepEqual(f.read(),switched);
});

test('另一窗口刚加入或已装好同件装备时，按保存时的清单更新，不丢装包进度',()=>{
  for(const setup of [state=>state,withPackedOutfit]){
    const f=open('garmentDialog("g0")',2,setup);
    const expected=core.addGarmentsToTrip(f.read(),['g0']);
    Object.assign(linked(expected),{status:'packed',qty:3,packingLocation:'luggage'});
    f.external(expected);f.submit();
    Object.assign(expected.wardrobe[0],{name:'周末那套',category:'pants'});
    Object.assign(linked(expected),{name:'周末那套',category:'穿戴',slot:'pants'});
    assert.deepEqual(f.read(),expected);
  }
});

test('旧记录修正前另一窗口已移除装备时，阻止假成功，保留行程和输入',()=>{
  const f=open('garmentDialog("g0")',2,state=>{
    const next=withPackedOutfit(state);
    linked(next).name='旧名称';
    return next;
  });
  const removed=core.removeGarment(f.read(),'g0');
  f.fields.set('name','外套0');f.fields.set('category','jacket');f.fields.set('refreshTrip','on');
  f.external(removed);f.submit();
  assert.equal(f.closed,false);assert.match(f.feedback,/装备/);
  assert.deepEqual(f.read(),removed);
});

test('保存搭配前另一窗口已改名或换类时，不按过时的装备抵扣清单',()=>{
  for(const patch of [{name:'新外套'},{category:'camera'}]){
    const f=open('boardOutfitDialog(["g0","g1"])');
    const updated=f.read();
    Object.assign(updated.wardrobe[0],patch);
    f.external(updated);f.fields.set('pack','on');f.submit();
    assert.equal(f.closed,false);assert.match(f.feedback,/装备/);
    assert.deepEqual(f.read(),updated);
  }
});

for(const entry of ['buildOutfitDialog()','boardOutfitDialog(["g0","g1"])']){
  test(entry+' 保存失败在弹窗内提示，重试只保存一套且保留原记录',()=>{
    const f=open(entry),before=f.read();
    f.block(true);f.submit();
    assert.match(f.feedback,/空间不足/);
    assert.equal(f.closed,false);assert.deepEqual(f.read(),before);
    f.block(false);f.submit();
    const after=f.read();
    assert.equal(f.closed,true);assert.equal(after.outfits.length,1);
    assert.equal(after.outfits[0].name,'周末那套');
    assert.deepEqual(after.outfits[0].garmentIds,['g0','g1']);
    assert.deepEqual(after.wardrobe,before.wardrobe);assert.deepEqual(after.trips,before.trips);
  });
}

test('自由搭配漏选或超过单套上限时就地说明如何改，修正后可以保存',()=>{
  const f=open('buildOutfitDialog()',31);
  f.submit();assert.match(f.feedback,/30/);assert.equal(f.read().outfits.length,0);
  const ids=f.ids.splice(0);
  f.submit();assert.match(f.feedback,/至少|1.*件/);assert.equal(f.closed,false);
  f.ids.push(...ids.slice(0,30));f.submit();
  assert.equal(f.read().outfits[0].garmentIds.length,30);
});

test('单品跨类别保存成功才切换筛选并定位，不改变全部视图或覆盖旧行程',()=>{
  for(const entry of ['garmentDialog()','garmentDialog("g0")']){
    const f=open(entry),before=f.read();
    f.block(true);f.submit();
    assert.equal(f.ui.garmentFilter,'jacket');assert.deepEqual(f.read(),before);
    f.block(false);f.submit();
    assert.equal(f.ui.garmentFilter,'pants');assert.equal(f.focused,true);
    assert.deepEqual(f.read().trips,before.trips);
  }
  const all=open('garmentDialog()');all.ui.garmentFilter='all';all.submit();
  assert.equal(all.ui.garmentFilter,'all');
});
