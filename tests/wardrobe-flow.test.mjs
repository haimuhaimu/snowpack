import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import * as core from '../docs/core.mjs';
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
function open(kind,count=2){
  const initial=core.createInitialState();
  initial.wardrobe=Array.from({length:count},(_,i)=>({id:'g'+i,name:'外套'+i,category:'jacket',color:'black',photo:''}));
  const state=core.addAllWardrobeToBoard(initial);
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
    ...core,state,structuredClone,recordBoardChange,boardHistory:createBoardHistory(),
    KEY:'fixture',lastLocalRaw:disk,storageProblem:'',saveProblem:'',cloudSync:null,
    localStorage:{getItem:()=>disk,setItem:(_,value)=>{if(blocked)throw Error('quota');disk=value;}},
    // Convert objects created by the VM back to this realm for plain-object checks.
    validateState:value=>core.validateState(structuredClone(value)),prepareBoard:value=>value,
    wardrobeView:'list',garmentFilter:'jacket',tab:'wardrobe',
    $:s=>s.includes('error')?error:s.includes('edit-garment')?button:form,
    CSS:{escape:id=>id},document:{querySelector:()=>button},render(){},toast(){},
    showModal:(_,html)=>{body=html;},closeModal:()=>{closed=true;},
    categoryIcon:c=>c,esc:s=>s,garmentVisual:()=>'',colorFor:()=>({label:'黑色'}),icon:()=>'',
    FormData:class{get(key){return fields.get(key);}getAll(){return ids;}has(){return false;}},
  };
  runInNewContext(source+'\n'+kind,ui);
  return {
    submit(){submit({preventDefault(){},currentTarget:form});},
    block(value){blocked=value;},ids,fields,ui,read:()=>JSON.parse(disk),
    get closed(){return closed;},get focused(){return focused;},
    get feedback(){return body.includes('role="alert"')&&!error.hidden?error.textContent:'';},
  };
}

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
