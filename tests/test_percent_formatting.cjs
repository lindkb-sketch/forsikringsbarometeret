/* Execute the real inline production formatter, including its DOM refresh. */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const source=html.match(/<script id="percent-one-decimal">([\s\S]*?)<\/script>/)?.[1];
assert.ok(source,'Missing actual production percent formatter');
const normalize=s=>s.replace(/[\s\u00a0\u202f]/g,'').replace('−','-');
test('percentage display preserves grouped values, signs, decimals and idempotence',()=>{
 const samples=[
  ['104\u00a0000,0 %','104000,0%'],['104\u202f000,0 %','104000,0%'],
  ['104 000,0 %','104000,0%'],['104000 %','104000,0%'],
  ['−12\u00a0345,67 %','-12345,7%'],['-3.24%','-3,2%'],
  ['Q4 2026: 93%','Q42026:93,0%'],['80 % og 12,7 %','80,0%og12,7%'],['0 %','0,0%']
 ];
 const nodes=samples.map(([input])=>({nodeValue:input,parentElement:{closest:()=>null}}));
 const marketNodes=['+1,25 %','−0,05 %','+3,70 %','Markedsandel 17,22 %'].map(nodeValue=>({nodeValue,parentElement:{closest:selector=>selector.includes('#market-analysis')?{}:null}}));
 nodes.push(...marketNodes);
 const marketBefore=marketNodes.map(node=>node.nodeValue);
 const app={};
 const tasks=[];
 let onMutation;
 const sandbox={
  document:{getElementById:()=>app,createTreeWalker:()=>{
   let index=-1;
   return {nextNode:()=>++index<nodes.length,get currentNode(){return nodes[index];}};
  }},
  NodeFilter:{SHOW_TEXT:4},
  MutationObserver:class{constructor(callback){onMutation=callback;}observe(){}},
  queueMicrotask:callback=>tasks.push(callback),Intl
 };
 vm.runInNewContext(source,sandbox);
 const flush=()=>{while(tasks.length)tasks.shift()();};
 flush();
 nodes.slice(0,samples.length).forEach((node,i)=>assert.equal(normalize(node.nodeValue),samples[i][1],samples[i][0]));
 assert.deepEqual(marketNodes.map(node=>node.nodeValue),marketBefore,'Market analysis owns its selected comparison precision');
 const once=nodes.map(node=>node.nodeValue);
 onMutation();flush();
 assert.deepEqual(nodes.map(node=>node.nodeValue),once,'Formatting must be idempotent');
});
