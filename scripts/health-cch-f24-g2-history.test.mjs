import test from "node:test";
import assert from "node:assert/strict";
import {selectF24ComparableHistory as select,selectF24PreparationHistory as prepare,selectF24PreviousEquipment as previous,isF24FreeLoadExercise as free} from "../.tmp-cch-f24-g2/f24ComparableHistory.js";
const row=(x={})=>({sessionId:"prior",sessionStartedAt:"2026-11-20T10:00:00Z",
  workoutExerciseId:"prior-set",exerciseId:"supino",equipmentLabel:"Máquina A",
  loadValue:80,loadUnit:"kg",reps:8,rir:2,completedAt:"2026-11-20T10:30:00Z",...x});
test("same confirmed equipment takes priority over newer different equipment",()=>{
 const x=select("supino"," máquina a ",[
  row({sessionId:"newer",equipmentLabel:"Máquina B",sessionStartedAt:"2026-11-22T10:00:00Z",loadValue:130}),
  row()
 ]);
 assert.equal(x?.loadValue,80);
 assert.equal(x?.sessionId,"prior");
});
test("missing machine provenance and other exercise fail closed without load comparison",()=>{
 for(const equipment of [null,"", "Máquina B"])assert.equal(select("supino",equipment,[row()]),null);
 assert.equal(select("supino","Máquina A",[row({equipmentLabel:null})]),null);
 assert.equal(select("outro","Máquina A",[row()]),null);
});
test("invalid sets and chronology are not shown as comparable",()=>{
 for(const bad of [
  {reps:0},{loadValue:null},{loadValue:NaN},{loadUnit:"bodyweight"},
  {completedAt:null},{sessionStartedAt:"invalid"}
 ])assert.equal(select("supino","Máquina A",[row(bad)]),null);
});
test("latest comparable session and completed set wins; no arithmetic inference",()=>{
 const x=select("supino","Máquina A",[row(),row({sessionId:"new",
   sessionStartedAt:"2026-11-21T10:00:00Z",completedAt:"2026-11-21T11:00:00Z",loadValue:85,reps:6})]);
 assert.equal(x?.loadValue,85);assert.equal(x?.reps,6);assert.equal(x?.rir,2);
});

test("historical RIR preserves zero, decimals and missing values; invalid RIR is never displayed",()=>{
 for(const rir of [0,1.5,2])assert.equal(select("supino","Máquina A",[row({rir})])?.rir,rir);
 for(const rir of [null,-1,NaN,Infinity]){
  const reference=select("supino","Máquina A",[row({rir})]);
  assert.equal(reference?.rir,null);assert.equal(reference?.loadValue,80);
 }
});

test("preparation exposes factual history without promoting unconfirmed equipment",()=>{
 const rows=[row({equipmentLabel:null}),row({equipmentLabel:null,loadValue:85,reps:7,completedAt:"2026-11-20T10:35:00Z"}),row({exerciseId:"other",loadValue:300})];
 assert.equal(select("supino",null,rows),null);
 const h=prepare("supino",rows);
 assert.equal(h.equipmentLabel,null);
 assert.deepEqual(h.sets.map(s=>s.loadValue),[80,85]);
 assert.equal(prepare("missing",rows),null);
});

test("previous equipment remains a suggestion, exact exercise only",()=>{
 const rows=[row(),row({sessionId:"new",sessionStartedAt:"2026-11-22T10:00:00Z",equipmentLabel:null}),row({exerciseId:"other",equipmentLabel:"Máquina B"})];
 assert.equal(previous("supino",rows),"Máquina A");
 assert.equal(select("supino",null,rows),null);
 assert.equal(previous("unknown",rows),null);
});
test("only explicit unambiguous free load catalogue evidence hides machine prompt",()=>{
 const e=equipment_type=>({requirement_type:"required",equipmentItem:{equipment_type}});
 assert.equal(free([e("free_weight"),e("bench")]),true);
 assert.equal(free([e("bar")]),true);
 assert.equal(free([e("cable"),e("free_weight")]),false);
 assert.equal(free([{requirement_type:"required",equipmentItem:null}]),false);
 assert.equal(free([]),false);
});
