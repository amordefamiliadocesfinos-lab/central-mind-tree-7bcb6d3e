// Compare the native SDK output with the approved contract, not raw JSON formatting.
// Never normalize away a missing additionalProperties or change a tool's accepted inputs.
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";

function canonical(value,root=value,refs=[]){
 if(Array.isArray(value))return value.map(v=>canonical(v,root,refs));
 if(value===null||typeof value!=="object")return value;
 if(Object.hasOwn(value,"$ref")){
  const ref=value.$ref;
  assert.equal(Object.keys(value).length,1,"ref siblings require explicit review");
  assert.ok(typeof ref==="string"&&ref.startsWith("#/")&&!refs.includes(ref),"nonlocal or cyclic ref");
  const target=ref.slice(2).split("/").reduce((node,key)=>{
   const part=key.replace(/~1/g,"/").replace(/~0/g,"~");
   assert.ok(node&&Object.hasOwn(node,part),"invalid JSON pointer: "+ref);
   return node[part];
  },root);
  return canonical(target,root,[...refs,ref]);
 }
 return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k],root,refs)]));
}
function normalize(manifest){
 const copy=structuredClone(manifest);
 for(const t of copy.mcp.tools){
  t.inputSchema=canonical(t.inputSchema);
  // Only normalize a mathematically impossible optional property in the
  // exact no-argument tool. Never normalize a missing/true closed-object flag.
  const s=t.inputSchema;
  if(t.name==="financial_context_references"&&s?.type==="object"&&
     s.additionalProperties===false&&Object.keys(s.properties??{}).length===1&&
     Object.hasOwn(s.properties,"__no_arguments")&&
     JSON.stringify(s.properties.__no_arguments)==='{"not":{}}'&&
     (!Object.hasOwn(s,"required")||(Array.isArray(s.required)&&s.required.length===0))){
   s.properties={};
   if(Object.hasOwn(s,"required"))delete s.required;
  }
  t.outputSchema=canonical(t.outputSchema);
 }
 return canonical(copy);
}
function diff(a,b,path=""){
 if(JSON.stringify(a)===JSON.stringify(b))return [];
 if(a===null||b===null||typeof a!=="object"||typeof b!=="object"||Array.isArray(a)!==Array.isArray(b)){
  return [{path,approved:a,generated:b}];
 }
 return [...new Set([...Object.keys(a),...Object.keys(b)])].flatMap(k=>diff(a[k],b[k],path+"/"+k));
}
const [approvedPath,generatedPath,mode]=process.argv.slice(2);
assert.ok(approvedPath&&generatedPath,"usage: check-native-mcp-contract.mjs approved.json generated.json [--known-drift]");
const read=p=>JSON.parse(readFileSync(p,"utf8"));
const approved=normalize(read(approvedPath));
const generated=normalize(read(generatedPath));
assert.equal(approved.mcp.tools.length,10);
assert.equal(new Set(generated.mcp.tools.map(t=>t.name)).size,10);
const refIndex=approved.mcp.tools.findIndex(t=>t.name==="financial_context_references");
assert.ok(refIndex>=0);
assert.equal(approved.mcp.tools[refIndex].inputSchema.additionalProperties,false);
assert.deepEqual(approved.mcp.tools[refIndex].inputSchema.properties,{});
const differences=diff(approved,generated);
console.log(JSON.stringify({differences},null,2));
if(mode==="--known-drift"){
 assert.deepEqual(differences,[{path:"/mcp/tools/"+refIndex+"/inputSchema/additionalProperties",approved:false,generated:undefined}]);
 console.log("PASS historical regression detected; not an approval of generated contract");
}else{
 assert.deepEqual(differences,[],"native manifest changed the approved contract");
 console.log("PASS native MCP contract parity");
}
