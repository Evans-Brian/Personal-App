const assert=require('node:assert/strict');
const plans=require('../static/plans.js');
const {board,change,shift,rebase}=require('../static/task-board.js');
const date='2026-10-31',source='2026-10-30',key=text=>source+':'+text;
const marker=choices=>'<!-- carry-review: '+encodeURIComponent(JSON.stringify(choices))+' -->\n';
const base='### How am I feeling this morning?\n\n\n### Priority Tasks\n\n- Write\n\n### Secondary Tasks\n\n- Read\n\n### Thoughts\n\n';
const carry={source,items:['Handled','[If time] Bonus','Write'],reviewed:true};
function model(choices={},tasks=[],incoming=carry){
  return board({date,sections:{morning:marker(choices)+base,evening:plans.serialize(tasks)}},incoming);
}
for(const action of ['Completed','Deleted','Added to Priority Tasks','Added to Secondary Tasks','Added to good-day plans','Added to if-time','Skipped today','Skipped until 2026-11-07']){
  const choices={[key('Handled')]:action};
  const state=model(choices);
  assert.deepEqual(state.buckets.carry.map(item=>item.text),['[If time] Bonus','Write']);
  assert.equal(state.buckets.done.length,action==='Completed'?1:0);
  assert.deepEqual(state.choices,choices);
}
assert.equal(model({},[],{...carry,entries:[]}).buckets.carry.length,0);
const before=model(),[item,extra,existing]=before.buckets.carry;
for(const [op,decision] of [['complete','Completed'],['remove','Deleted']]){
  assert.deepEqual(change(before,item,op),{decisions:{[item.key]:decision}});
}
const completed=model({[item.key]:'Completed'});
assert.deepEqual(change(completed,completed.buckets.done[0],'reopen'),{decisions:{[item.key]:null}});
for(const [group,label,prefix] of [['priority','Priority Tasks',''],['secondary','Secondary Tasks','[If time] ']]){
  assert.deepEqual(change(before,extra,'plan',{group}),{append:prefix+'Bonus',decisions:{[extra.key]:'Added to '+label}});
}
assert.equal(change(before,extra,'plan').append,'[If time] Bonus');
assert.equal(change(before,existing,'plan',{group:'secondary'}).append,undefined);
assert.equal(change(before,existing,'plan',{group:'secondary'}).decisions[existing.key],'Added to Priority Tasks');
for(const [days,due] of [[1,'2026-11-01'],[7,'2026-11-07'],[3,'2026-11-03']]){
  assert.equal(shift(date,days),due);
  assert.deepEqual(change(before,item,'schedule',{due}),{decisions:{[item.key]:'Skipped until '+due}});
}
for(const due of [date,'','2025-12-31','invalid'])assert.throws(()=>change(before,item,'schedule',{due}));
assert.equal(before.tasks.length,2);
assert.equal(before.buckets.carry.length,3);
assert.deepEqual(before.choices,{});
const multi=model({},[],{entries:[{key:'2026-10-29:Older',text:'Older',source:'2026-10-29',reviewed:false},{...item,reviewed:true}]});
assert.deepEqual(multi.buckets.carry.map(t=>[t.source,t.reviewed]),[['2026-10-29',false],[source,true]]);

const transform=(m,t,action,value)=>model({},plans.split(change(m,t,action,value).checklist).tasks);
const first=before.buckets.priority[0];
const checked=transform(before,first,'complete');
assert.equal(checked.buckets.done[0].text,'Write');
assert.equal(checked.buckets.priority.length,0);
assert.equal(transform(checked,checked.buckets.done[0],'reopen').buckets.priority.length,1);
const deferred=transform(before,first,'schedule',{due:'2026-11-07'});
assert.equal(deferred.buckets.priority.length,0);
assert.equal(transform(deferred,{source:date,carry:true,text:'Write'},'plan').buckets.priority.length,1);
const moved=transform(before,first,'move',{index:1,after:true,group:'secondary'});
assert.deepEqual(moved.buckets.secondary.map(t=>t.text),['[If time] Read','[If time] Write']);
const edited=transform(moved,moved.buckets.secondary[1],'edit',{group:'priority',name:'New name',time:'17:30',note:'Extra\ncontext'});
assert.equal(edited.buckets.priority[0].original,'Write');
assert.equal(edited.buckets.priority[0].note,'Extra\ncontext');
assert.throws(()=>change(before,null,'new',{name:'Write',group:'secondary'}));
assert.throws(()=>change(before,null,'new',{name:'New\n## Evening',group:'secondary'}));

const morning=base.replace('- Write','- Write\n- New task');
const draft=marker({})+base.replace('morning?\n','morning?\nSome unsaved writing\n');
const merged=rebase('morning',base,marker({[item.key]:'Deleted'})+morning,draft);
assert.match(merged,/Some unsaved writing/);
assert.deepEqual(plans.morning(merged),['Write','New task','[If time] Read']);
assert.equal(plans.review(merged).choices[item.key],'Deleted');
assert.equal(rebase('morning',base,morning,draft.replace('Write','Changed by hand')),null);
const section='### Notes\n\nSaved\n';
const changed=plans.serialize([{text:'Read',done:true}])+section;
const fresh=rebase('evening',section,changed,section+'My draft\n');
assert.equal(plans.split(fresh).tasks[0].done,true);
assert.match(fresh,/My draft/);
assert.equal(rebase('evening',section,changed+'Another device',section+'My draft'),null);
console.log('One shared task board, carry choices, early return, follow-through, and draft isolation passed.');
