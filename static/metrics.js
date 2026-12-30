/* Withings and Screen Time use calendar dates, including the hours before 2 a.m. */
(() => {
  const $ = id => document.getElementById(id);
  const {chart} = window.JournalCharts;
  const dayKey = date => [date.getFullYear(), date.getMonth()+1, date.getDate()]
    .map(value => String(value).padStart(2,'0')).join('-');
  const dayLabel = day => new Date(day+'T12:00:00').toLocaleDateString(undefined,
    {month:'short',day:'numeric',year:'numeric'});
  const localTime = timestamp => new Date(timestamp).toLocaleString(undefined,
    {dateStyle:'medium',timeStyle:'short'});
  const mean = values => values.reduce((sum,value) => sum+value,0) / values.length;
  const element = (tag,text) => {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  };
  const duration = seconds => {
    const total = Math.round(seconds);
    const hours = Math.floor(total / 3600), minutes = Math.floor(total / 60) % 60;
    return [hours && hours+'h', minutes && minutes+'m', total%60 && total%60+'s'].filter(Boolean).join(' ') || '0m';
  };
  function weightSeries(readings) {
    // Use one value per day so multiple weigh-ins don't give that day extra weight.
    const daily = new Map();
    for (const reading of readings) {
      daily.set(dayKey(new Date(reading.measured_at * 1000)), reading.kg);
    }
    const rows = [...daily].map(([day,kg]) => ({day,kg}));
    return rows.map((row,index) => {
      const start = Date.parse(row.day+'T00:00:00Z') - 6*86400000;
      const week = rows.slice(Math.max(index-6,0), index+1)
        .filter(value => Date.parse(value.day+'T00:00:00Z') >= start);
      return {...row,average:mean(week.map(value => value.kg)),count:week.length};
    });
  }
  function appTotals(days) {
    const totals = new Map();
    for (const day of days) {
      for (const app of day.apps) {
        const key = app.name.toLowerCase();
        if (!totals.has(key)) totals.set(key,{name:app.name,seconds:0});
        totals.get(key).seconds += app.seconds;
      }
    }
    return [...totals.values()].sort((a,b) => b.seconds-a.seconds || a.name.localeCompare(b.name));
  }

  async function api(path,body) {
    const response = await fetch(path,body ? {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)
    } : {});
    const result = await response.json();
    if (!response.ok) throw Error(result.error || 'Could not load this dashboard.');
    return result;
  }
  function message(page,text,error=false) {
    const status = $(page+'-status');
    status.textContent = text;
    status.classList.toggle('error',error);
  }
  function overview(page,items) {
    const box = $(page+'-overview');
    box.replaceChildren();
    for (const [name,value,detail] of items) {
      const item = element('div','');
      item.append(element('span',name),element('strong',value),element('small',detail));
      box.append(item);
    }
  }
  function rangeForm(page,days,update) {
    const form = $('metrics-range').content.firstElementChild.cloneNode(true);
    $(page+'-range').append(form);
    const fields = form.elements;
    fields.range.value = days;
    function dates() {
      const preset = fields.range.value;
      if (preset === 'custom') return;
      const end = new Date(), start = new Date(end);
      if (preset === 'all') start.setFullYear(2000,0,1);
      else start.setDate(start.getDate() - Number(preset) + 1);
      fields.start.value = dayKey(start);
      fields.end.value = dayKey(end);
    }
    fields.range.addEventListener('change',dates);
    for (const input of [fields.start,fields.end]) {
      input.addEventListener('change',() => {fields.range.value = 'custom';});
    }
    form.addEventListener('submit',event => {
      event.preventDefault();
      if (fields.start.value > fields.end.value) {
        message(page,'Choose a start date on or before the end date.',true);
        return;
      }
      update();
    });
    dates();
    return fields;
  }

  let unit = 'lb', weights = [], weightTimer, weightRequest = 0;
  try { if (localStorage.getItem('weight-unit') === 'kg') unit = 'kg'; } catch {}
  const weightRange = rangeForm('weight','90',loadWeight);
  const weightFormat = new Intl.NumberFormat(undefined,{minimumFractionDigits:1,maximumFractionDigits:1});
  const weightLabel = kg => weightFormat.format(unit === 'kg' ? kg : kg / 0.45359237)+' '+unit;
  function renderWeight() {
    for (const name of ['kg','lb']) $('weight-'+name).setAttribute('aria-pressed',String(name===unit));
    const inRange = day => day >= weightRange.start.value && day <= weightRange.end.value;
    const rows = weightSeries(weights).filter(row => inRange(row.day));
    const readings = weights.filter(row => inRange(dayKey(new Date(row.measured_at*1000))));
    $('weight-results').hidden = !rows.length;
    $('weight-empty').hidden = Boolean(rows.length);
    $('weight-empty').textContent = weights.length ? 'No weigh-ins for this period.' :
      'Your Withings readings will appear here after your first weigh-in and sync.';
    if (!rows.length) return;
    const last = rows.at(-1), change = last.kg - rows[0].kg;
    const delta = change > 0 ? '+'+weightLabel(change) : weightLabel(change);
    overview('weight',[
      ['Latest weigh-in',weightLabel(last.kg),localTime(readings.at(-1).measured_at*1000)],
      ['7-day average',weightLabel(last.average),last.count+' recorded '+(last.count===1 ? 'day' : 'days')],
      ['Change',rows.length>1 ? delta : '—',rows.length>1 ? dayLabel(rows[0].day)+' – '+dayLabel(last.day) : 'One recorded day']
    ]);
    const values = rows.flatMap(row => [row.kg,row.average]);
    const min = Math.min(...values), max = Math.max(...values);
    const padding = Math.max(0.2,(max-min)*0.1);
    chart($('weight-chart'),rows,[
      {key:'kg',name:'Last weigh-in',color:'var(--chart-asleep, #355977)'},
      {key:'average',name:'7-day average',color:'var(--chart-wake, #345b47)'}
    ],{
      label:'Weight over time',format:weightLabel,domain:[min-padding,max+padding],gapDays:7,fitWidth:true,
      caption:'The average uses the last weigh-in on each recorded day in the preceding seven days, including that day. Gaps longer than a week break the line.'
    });
    const table = $('weight-readings');
    table.replaceChildren();
    const head = table.createTHead().insertRow();
    head.append(element('th','Date and time'),element('th','Weight'));
    const body = table.createTBody();
    for (const reading of readings.reverse()) {
      const row = body.insertRow();
      row.insertCell().textContent = localTime(reading.measured_at*1000);
      row.insertCell().textContent = weightLabel(reading.kg);
    }
  }
  async function loadWeight() {
    clearTimeout(weightTimer);
    const id = ++weightRequest;
    try {
      const result = await api('/api/withings/weight');
      if (id !== weightRequest) return;
      const {status,setup_allowed:local} = result;
      weights = result.readings;
      $('weight-sync').hidden = !status.connected;
      $('weight-sync').disabled = status.syncing;
      $('weight-sync').textContent = status.syncing ? 'Syncing…' : 'Sync now';
      $('weight-setup').hidden = status.connected;
      $('weight-settings').hidden = !local;
      $('weight-remote').hidden = local;
      $('weight-local').href = new URL('/#weight',status.redirect_uri).href;
      $('weight-callback').textContent = status.redirect_uri;
      $('weight-reconnect').hidden = !status.configured;
      if (!status.configured) $('weight-registration').open = true;
      $('weight-connection').hidden = !local || !status.connected;
      $('weight-data').hidden = !status.connected && !weights.length;
      const summary = status.connected ? (status.last_sync ? 'Withings synced '+localTime(status.last_sync) :
        'Withings connected. Waiting for the first sync.') : 'Withings disconnected.';
      const schedule = status.connected && Number.isInteger(status.daily_sync_hour)
        ? ` · Daily sync at ${status.daily_sync_hour} a.m. (PC time)` : '';
      message('weight',status.error || (status.syncing ? 'Importing Withings readings…' : summary+schedule),Boolean(status.error));
      renderWeight();
      if (status.syncing && location.hash==='#weight') weightTimer = setTimeout(loadWeight,1500);
    } catch (error) {
      if (id === weightRequest) message('weight',error.message,true);
    }
  }
  async function withings(action,body={}) {
    if (action==='connect' && !mayLeave()) return;
    try {
      const result = await api('/api/withings/'+action,body);
      if (action==='connect') {
        $('weight-client-secret').value = '';
        window.location.assign(result.url);
      } else {
        await loadWeight();
      }
    } catch (error) {
      message('weight',error.message,true);
    }
  }
  $('weight-form').addEventListener('submit',event => {
    event.preventDefault();
    withings('connect',{client_id:$('weight-client-id').value,client_secret:$('weight-client-secret').value});
  });
  for (const id of ['weight-reconnect','weight-renew']) $(id).onclick = () => withings('connect');
  $('weight-disconnect').onclick = () => withings('disconnect');
  $('weight-sync').onclick = () => withings('sync');
  for (const name of ['kg','lb']) {
    $('weight-'+name).onclick = () => {
      unit = name;
      try { localStorage.setItem('weight-unit',name); } catch {}
      renderWeight();
    };
  }

  let exports = [], screenRequest = 0;
  const screenRange = rangeForm('screen-time','30',loadScreen);
  const device = $('screen-time-device'), dayChoice = $('screen-time-day');
  function renderApps() {
    const days = exports.filter(day => day.device===device.value && (dayChoice.value==='all' || day.day===dayChoice.value));
    const apps = appTotals(days);
    const total = apps.reduce((sum,app) => sum+app.seconds,0);
    $('screen-time-total').textContent = duration(total)+' across '+apps.length+' '+(apps.length===1 ? 'app' : 'apps');
    const list = $('screen-time-apps');
    list.replaceChildren();
    for (const app of apps) {
      const row = element('li',''), bar = element('span','');
      bar.setAttribute('aria-hidden','true');
      bar.style.width = (total ? app.seconds / total * 100 : 0)+'%';
      row.append(element('span',app.name),element('strong',duration(app.seconds)),bar);
      list.append(row);
    }
  }
  function renderScreen() {
    const days = exports.filter(day => day.device===device.value);
    $('screen-time-results').hidden = !days.length;
    $('screen-time-empty').hidden = Boolean(days.length);
    if (!days.length) return;
    const latest = days.at(-1);
    overview('screen-time',[
      ['Latest day',duration(latest.seconds),dayLabel(latest.day)],
      ['Daily average',duration(mean(days.map(day => day.seconds))),days.length+' recorded '+(days.length===1 ? 'day' : 'days')],
      ['Most used',appTotals(days)[0]?.name || '—','Across this period']
    ]);
    chart($('screen-time-chart'),days,[{key:'seconds',name:'App time',color:'var(--chart-asleep, #355977)'}],{
      label:'App time by day',format:duration,fitWidth:true,axisFormat:seconds => duration(Math.round(seconds/60)*60),
      caption:'Totals add the exported app durations. Missing days leave gaps and are excluded from the average.'
    });
    const selected = dayChoice.value;
    dayChoice.replaceChildren(new Option('All days in view','all'));
    for (const day of [...days].reverse()) dayChoice.add(new Option(dayLabel(day.day),day.day));
    dayChoice.value = selected==='all' || days.some(day => day.day===selected) ? selected : latest.day;
    renderApps();
  }
  async function loadScreen() {
    const id = ++screenRequest;
    const dates = new URLSearchParams({start:screenRange.start.value,end:screenRange.end.value});
    try {
      const result = await api('/api/screen-time?'+dates);
      if (id!==screenRequest) return;
      const previous = device.value;
      device.replaceChildren(...result.devices.map(name => new Option(name,name)));
      if (result.devices.includes(previous)) device.value = previous;
      $('screen-time-device-label').hidden = result.devices.length<2;
      const backfill = result.backfills?.find(item => item.device.toLowerCase() === device.value.toLowerCase())
        || result.backfills?.[0];
      $('screen-time-data').hidden = !result.devices.length || (backfill && !result.days.length);
      if (!result.devices.length && !backfill) $('screen-time-setup').open = true;
      $('screen-time-endpoint').textContent = result.endpoint || 'Set up private Tailscale access to receive exports.';
      $('screen-time-test').disabled = !result.endpoint || location.origin!==new URL(result.endpoint).origin;
      $('screen-time-test').title = $('screen-time-test').disabled ? 'Open the app over Tailscale to test.' : '';
      const status = backfill
        ? `Backfill for ${backfill.device} · Send ${dayLabel(backfill.next_date)} next · Ends ${dayLabel(backfill.end)}`
        : result.last_import ? 'Last import '+localTime(result.last_import) : 'Waiting for your first iPhone export.';
      message('screen-time',status);
      exports = result.days.map(day => ({...day,seconds:day.apps.reduce((sum,app) => sum+app.seconds,0)}));
      renderScreen();
    } catch (error) {
      if (id===screenRequest) message('screen-time',error.message,true);
    }
  }
  device.onchange = renderScreen;
  dayChoice.onchange = renderApps;
  $('screen-time-refresh').onclick = loadScreen;
  $('screen-time-test').onclick = async () => {
    const result = $('screen-time-test-result');
    result.textContent = 'Checking connection…';
    try {
      const response = await api('/api/screen-time',{date:'yesterday',device:'iPhone',apps:[{name:'Test',seconds:1}],test:true});
      if (!response.ok || response.saved!==false) throw Error('Could not verify the connection.');
      result.textContent = 'Connected. This device can send data to the app. The test saved no entries.';
    } catch (error) {
      result.textContent = error.message;
    }
  };
  for (const button of document.querySelectorAll('[data-copy]')) {
    button.onclick = async () => {
      const address = $(button.dataset.copy);
      try {
        await navigator.clipboard.writeText(address.textContent);
        button.textContent = 'Copied';
      } catch {
        const range = document.createRange();
        range.selectNodeContents(address);
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
        button.textContent = 'Select Copy';
      }
      setTimeout(() => {button.textContent='Copy URL';},2500);
    };
  }
  function navigate() {
    clearTimeout(weightTimer);
    if (location.hash==='#weight') loadWeight();
    if (location.hash==='#screen-time') loadScreen();
  }
  window.addEventListener('hashchange',navigate);
  document.addEventListener('visibilitychange',() => { if (!document.hidden) navigate(); });
  navigate();
})();
