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
function editor(habits={},privateData=''){
  const raw='### Reflection\n\nAn answer.\n'+plans.serializeHabits(habits)+privateData,parent=new Element('section');
  let changes=0;
  const context=vm.createContext({JournalPlans:plans,document:{createElement:tag=>new Element(tag)},changed:()=>changes++});
  const drank=new Element('div'),amount=new Element('select'),count=new Element('label');
  const controls={entry:{value:raw},'caffeine-field':parent,'drank-alcohol':drank,'alcohol-amount':amount,'drink-count':count,
    medication:new Element('div'),jo:new Element('div'),'jo-worth':new Element('div'),'jo-details':new Element('div'),'jo-why':new Element('textarea')};
  for(const [id,field] of Object.entries(controls))field.id=id;
  context.el=id=>controls[id]||{value:id.startsWith('answer-')?'An answer.':''};
  vm.runInContext(picker,context);context.showIntake(plans.habits(raw).value);context.showPrivateHabits(raw);
  const nodes=[];function collect(node){nodes.push(node);node.children.forEach(collect);}collect(parent);
  const input=nodes.find(node=>node.id==='last-caffeine-intake'),status=nodes.find(node=>node.id==='caffeine-intake-status');
  const button=text=>nodes.find(node=>node.tag==='button' && node.textContent===text);
  controls['last-caffeine-intake']=input;
  Object.assign(context,{guided:true,period:'evening',entry:{date:'2026-11-06'},reviewTasks:[],parts:[{title:'Reflection'}]});
  vm.runInContext(content,context);
  function choose(key,value){
    const choices=controls[key].children.map(label=>label.children[0]);
    for(const option of choices)option.checked=option.value===String(value);
    choices.find(option=>option.checked).events.change();
  }
  return {input,status,button,drank,amount,count,choose,controls,raw:()=>context.content(),saveJO:()=>plans.jo(context.content()).value,
    save:()=>plans.habits(context.content()).value,changes:()=>changes,nodes};
}
const checkin=editor();
assert.equal(checkin.saveJO().jo,null);
assert.equal(checkin.save().medication_taken,undefined);
assert.equal(checkin.controls['jo-details'].hidden,true);
checkin.choose('jo',true);
assert.equal(checkin.saveJO().jo,true);
assert.equal(checkin.controls['jo-details'].hidden,false);
assert.equal(checkin.saveJO().worth_it,null);
checkin.choose('jo-worth',false);
assert.equal(checkin.saveJO().worth_it,false);
assert.equal(checkin.save().drank_alcohol,undefined);
checkin.choose('jo',false);
assert.equal(checkin.saveJO().jo,false);
assert.equal(checkin.saveJO().worth_it,null);
assert.equal(checkin.controls['jo-details'].hidden,true);
checkin.choose('jo',null);
assert.equal(checkin.saveJO().jo,null);
for(const value of [true,false,null]){
  checkin.choose('medication',value);
  const stored=checkin.save();
  assert.equal(stored.medication_taken,value);
  assert.equal(editor(stored).controls.medication.dataset.answer,String(value));
}
const legacy='\n<!-- evening-jo: '+encodeURIComponent(JSON.stringify({jo:false,worth_it:false,why:''}))+' -->\n';
const previous=editor({},legacy);
previous.choose('medication',true);
assert.equal(previous.saveJO().jo,null);
assert.ok(previous.raw().endsWith(legacy));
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
intake.choose('drank-alcohol',true);
assert.equal(intake.count.hidden,false);
assert.equal(intake.save().drank_alcohol,true);
assert.equal(intake.save().alcohol_amount,null);
for(const value of ['under-1','1','2','3','4','5','6+']){
  intake.amount.value=value;intake.amount.onchange();
  const restored=editor(intake.save());
  assert.equal(restored.drank.dataset.answer,'true');assert.equal(restored.count.hidden,false);
  assert.equal(restored.amount.value,value);
  restored.button('4 p.m.').events.click();
  assert.deepEqual(restored.save(),{custom:'kept',caffeine_last_intake:'16:00',drank_alcohol:true,alcohol_amount:value});
}
assert.equal(intake.changes(),8);
intake.choose('drank-alcohol',false);
assert.equal(intake.count.hidden,true);assert.equal(intake.amount.value,'');
assert.deepEqual(intake.save(),{custom:'kept',caffeine_after_4pm:true,drank_alcohol:false,alcohol_amount:null});
intake.choose('drank-alcohol',null);
assert.equal(intake.save().drank_alcohol,null);
