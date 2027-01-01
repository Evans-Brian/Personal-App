const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const plans=require('../static/plans.js');
const source=fs.readFileSync('static/app.js','utf8');
const picker=source.slice(source.indexOf('function caffeinePicker('),source.indexOf('function content()'));
const content=source.slice(source.indexOf('function content()'),source.indexOf('function showEditor('));
class Element {
  constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.attributes={};this.events={};this.value='';}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
  setAttribute(name,value){this.attributes[name]=value;}
  addEventListener(name,handler){this.events[name]=handler;}
}
function editor(habits={}){
  const raw='### Reflection\n\nAn answer.\n'+plans.serializeHabits(habits),parent=new Element('section');
  let changes=0;
  const context=vm.createContext({JournalPlans:plans,document:{createElement:tag=>new Element(tag)},changed:()=>changes++});
  const drank=new Element('input'),amount=new Element('select'),count=new Element('label');
  const controls={entry:{value:raw},'caffeine-field':parent,'drank-alcohol':drank,'alcohol-amount':amount,'drink-count':count,jo:{checked:false},'jo-worth':{checked:false},'jo-why':{value:''}};
  context.el=id=>controls[id]||{value:id.startsWith('answer-')?'An answer.':''};
  vm.runInContext(picker,context);context.showIntake(plans.habits(raw).value);
  const nodes=[];function collect(node){nodes.push(node);node.children.forEach(collect);}collect(parent);
  const input=nodes.find(node=>node.id==='last-caffeine-intake'),status=nodes.find(node=>node.id==='caffeine-intake-status');
  const button=text=>nodes.find(node=>node.tag==='button' && node.textContent===text);
  controls['last-caffeine-intake']=input;
  Object.assign(context,{guided:true,period:'evening',entry:{date:'2026-11-06'},reviewTasks:[],parts:[{title:'Reflection'}]});
  vm.runInContext(content,context);
  return {input,status,button,drank,amount,count,save:()=>plans.habits(context.content()).value,changes:()=>changes,nodes};
}
for(const [time,after] of [['00:00',false],['08:45',false],['15:00',false],['16:00',false],['16:01',true],['17:00',true],['19:00',true],['23:59',true],['none',false],[null,null],['25:00',null],['7 p.m.',null],['17:00\n',null],[1700,null]]){
  assert.equal(plans.caffeine({caffeine_last_intake:time}).after4pm,after);
}
for(const flag of [true,false]){
  const old=editor({caffeine_after_4pm:flag,custom_habit:'preserve',phone_game_before_morning_work:true,phone_game_before_afternoon_work:false});
  assert.equal(old.input.value,'');assert.match(old.status.textContent,/exact time not recorded/);
  assert.equal(old.save().caffeine_after_4pm,flag);assert.equal(old.save().custom_habit,'preserve');
  assert.equal(old.save().phone_game_before_morning_work,true);assert.equal(old.save().phone_game_before_afternoon_work,false);
  assert.equal(Object.hasOwn(old.save(),'caffeine_last_intake'),false);
  assert.equal(old.changes(),0,'Opening an entry must not create a draft.');
  old.button('5 p.m.').events.click();
  assert.equal(old.input.value,'17:00');assert.equal(old.button('5 p.m.').attributes['aria-pressed'],'true');
  assert.equal(old.save().caffeine_last_intake,'17:00');assert.equal(Object.hasOwn(old.save(),'caffeine_after_4pm'),false);
  assert.equal(old.save().phone_game_before_morning_work,true);assert.equal(old.save().phone_game_before_afternoon_work,false);assert.equal(old.save().custom_habit,'preserve');
}
const current=editor();
for(const key of ['phone_game_before_morning_work','phone_game_before_afternoon_work'])assert.equal(Object.hasOwn(current.save(),key),false,'New entries must not create answers for retired questions.');
assert.equal(plans.caffeine(current.save()).after4pm,null);
assert.equal(current.button('Not logged').attributes['aria-pressed'],'true');
for(const hour of [3,4,5,6,7]){
  current.button(`${hour} p.m.`).events.click();assert.equal(current.save().caffeine_last_intake,`${hour+12}:00`);
}
current.input.value='18:35';current.input.events.input();
assert.equal(current.save().caffeine_last_intake,'18:35');assert.match(current.status.textContent,/6:35 p.m./);
for(const key of ['phone_game_before_morning_work','phone_game_before_afternoon_work'])assert.equal(Object.hasOwn(current.save(),key),false,'Logging caffeine must not create retired answers.');
current.button('No caffeine').events.click();
assert.equal(current.input.value,'');assert.equal(current.save().caffeine_last_intake,'none');
assert.equal(current.button('No caffeine').attributes['aria-pressed'],'true');
current.button('Not logged').events.click();
assert.equal(current.save().caffeine_last_intake,null);assert.equal(plans.caffeine(current.save()).after4pm,null);
for(const intake of ['none','18:35',null]){
  const reloaded=editor({caffeine_last_intake:intake,caffeine_after_4pm:true});
  assert.equal(reloaded.save().caffeine_last_intake,intake);
  assert.equal(reloaded.input.value,intake && intake!=='none'?intake:'');
  assert.doesNotMatch(reloaded.status.textContent,/Earlier entry/);
}
assert.equal(current.nodes.filter(node=>node.tag==='button').length,7);
assert.ok(current.nodes.filter(node=>node.tag==='button').every(button=>button.type==='button'));
console.log('Caffeine picker, quick choices, custom times, unknown logs and legacy preservation checks passed.');
const intake=editor({caffeine_after_4pm:true,custom:'kept'});
assert.equal(intake.count.hidden,true);
assert.deepEqual(intake.save(),{caffeine_after_4pm:true,custom:'kept'});
intake.drank.checked=true;intake.drank.onchange();
assert.equal(intake.count.hidden,false);
assert.equal(intake.save().drank_alcohol,true);
assert.equal(intake.save().alcohol_amount,null);
for(const value of ['under-1','1','2','3','4','5','6+']){
  intake.amount.value=value;intake.amount.onchange();
  const restored=editor(intake.save());
  assert.equal(restored.drank.checked,true);assert.equal(restored.count.hidden,false);
  assert.equal(restored.amount.value,value);
  restored.button('4 p.m.').events.click();
  assert.deepEqual(restored.save(),{custom:'kept',caffeine_last_intake:'16:00',drank_alcohol:true,alcohol_amount:value});
}
assert.equal(intake.changes(),8);
intake.drank.checked=false;intake.drank.onchange();
assert.equal(intake.count.hidden,true);assert.equal(intake.amount.value,'');
assert.deepEqual(intake.save(),{custom:'kept',caffeine_after_4pm:true,drank_alcohol:false,alcohol_amount:null});
