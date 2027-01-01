/* Withings and Screen Time use calendar dates, including the hours before 2 a.m. */
(() => {
  const $ = id => document.getElementById(id);
  const chart = window.JournalCharts?.chart;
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
  function weekThrough(rows,index) {
    const start = Date.parse(rows[index].day+'T00:00:00Z') - 6*86400000;
    return rows.slice(Math.max(index-6,0),index+1)
      .filter(value => Date.parse(value.day+'T00:00:00Z') >= start);
  }
  function weightSeries(readings) {
    // Use one value per day so multiple weigh-ins don't give that day extra weight.
    const daily = new Map();
    for (const reading of readings) {
      daily.set(dayKey(new Date(reading.measured_at * 1000)), reading.kg);
    }
    const rows = [...daily].map(([day,kg]) => ({day,kg}));
    return rows.map((row,index) => {
      const week = weekThrough(rows,index);
      return {...row,average:mean(week.map(value => value.kg)),count:week.length};
    });
  }
  function appTotals(days) {
    const totals = new Map();
    for (const day of days) {
      for (const app of day.apps) {
        const key = app.name.toLowerCase();
        if (!totals.has(key)) totals.set(key,{name:app.name,category:app.category,seconds:0});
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
  function drawChart(target,rows,series,options) {
    if (!chart) {
      target.replaceChildren(element('p','The chart didn’t load. Reload the page to try again.'));
      return;
    }
    chart(target,rows,series,options);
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
    if (page==='screen-time') fields.range.add(new Option('Last 7 days','7'),0);
    fields.range.value = days;
    function dates() {
      const preset = fields.range.value;
      if (preset === 'custom') return;
      const end = new Date();
      // The daily shortcut exports yesterday, so end the week at the last complete day.
      if (page==='screen-time' && preset==='7') end.setDate(end.getDate()-1);
      const start = new Date(end);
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
    return {range:fields.range,start:fields.start,end:fields.end,dates};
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
    drawChart($('weight-chart'),rows,[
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

  let exports = [], screenRequest = 0, categoryNames = [], category = '', showAllCategories = false;
  let visibleStart = '';
  const screenFocus = {key:'filtered',average:false};
  const screenRange = rangeForm('screen-time','7',loadScreen);
  const device = $('screen-time-device'), dayChoice = $('screen-time-day');
  const compactTime = seconds => duration(seconds < 60 ? seconds : Math.round(seconds/60)*60);
  const share = (value,total) => total ? (100*value/total).toFixed(1)+'%' : '0%';
  const visibleDays = () => exports.filter(day => day.device===device.value && day.day>=visibleStart);

  function activitySeries(history,name) {
    const daily = history.map(day => {
      const filtered = day.apps.reduce((sum,app) => sum+(app.category===name ? app.seconds : 0),0);
      return {...day,filtered,remaining:Math.max(0,day.seconds-filtered)};
    });
    return daily.map((row,index) => {
      const week = weekThrough(daily,index);
      return {...row,averageCount:week.length,
        totalAverage:mean(week.map(day => day.seconds)),
        filteredAverage:mean(week.map(day => day.filtered)),
        remainingAverage:mean(week.map(day => day.remaining))};
    });
  }

  function categoryTotals(apps) {
    const totals = new Map();
    for (const app of apps) totals.set(app.category,(totals.get(app.category) || 0)+app.seconds);
    return [...totals].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0]));
  }
  function bar(value,maximum) {
    const fill = element('span','');
    fill.setAttribute('aria-hidden','true');
    fill.style.width = (maximum ? value/maximum*100 : 0)+'%';
    return fill;
  }
  function selectCategory(name) {
    category = name===category ? '' : name;
    screenFocus.key = 'filtered';
    dayChoice.value = 'all';
    renderScreen();
  }
  function renderCategories(groups,total) {
    const box = $('screen-time-categories'), more = $('screen-time-more');
    box.replaceChildren();
    $('screen-time-clear').hidden = !category;
    const shortList = groups.filter(([name],index) => index<5 || name===category);
    more.hidden = groups.length===shortList.length;
    more.setAttribute('aria-expanded',String(showAllCategories));
    more.textContent = showAllCategories ? 'Show fewer categories' : 'Show all '+groups.length+' categories';
    for (const [name,seconds] of showAllCategories ? groups : shortList) {
      const row = element('button','');
      row.type = 'button';
      row.setAttribute('aria-pressed',String(name===category));
      row.append(element('span',name),element('strong',compactTime(seconds)),element('span',share(seconds,total)),
                 bar(seconds,total));
      row.onclick = () => selectCategory(name);
      box.append(row);
    }
  }
  function renderWeek(days) {
    const weekdays = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
    const week = weekdays.map(() => []);
    for (const day of days) {
      const weekday = new Date(day.day+'T12:00:00Z').getUTCDay();
      week[(weekday+6)%7].push(category ? day.filtered : day.seconds);
    }
    const averages = week.map(values => values.length ? mean(values) : null);
    const max = Math.max(...averages);
    const box = $('screen-time-week');
    box.replaceChildren();
    $('screen-time-week-label').textContent = (category || 'All activity')+' · Recorded days only';
    for (const [index,name] of weekdays.entries()) {
      const seconds = averages[index], count = week[index].length;
      const row = element('div','');
      row.append(element('span',name),element('small',count+' '+(count===1?'day':'days')),
                 element('strong',seconds===null ? '—' : compactTime(seconds)),bar(seconds,max));
      box.append(row);
    }
  }
  async function changeCategory(app,select) {
    const status = $('screen-time-category-status');
    select.disabled = true;
    try {
      const saved = await api('/api/screen-time/category',{name:app.name,category:select.value});
      for (const day of exports) {
        for (const entry of day.apps) {
          if (entry.name.toLowerCase()===saved.name.toLowerCase()) entry.category = saved.category;
        }
      }
      status.textContent = app.name+' moved to '+saved.category+' across all dates.';
      status.classList.remove('error');
      renderScreen();
    } catch (error) {
      select.value = app.category;
      status.textContent = error.message;
      status.classList.add('error');
    } finally {
      status.hidden = false;
      select.disabled = false;
    }
  }
  function renderApps() {
    const days = visibleDays().filter(day => dayChoice.value==='all' || day.day===dayChoice.value);
    const apps = appTotals(days).filter(app => !category || app.category===category);
    const total = apps.reduce((sum,app) => sum+app.seconds,0);
    $('screen-time-app-title').textContent = category ? category+' by app' : 'Time by app';
    $('screen-time-total').textContent = duration(total)+' across '+apps.length+' '+(apps.length===1 ? 'app' : 'apps');
    const list = $('screen-time-apps');
    list.replaceChildren();
    for (const app of apps) {
      const row = element('li',''), select = element('select','');
      select.setAttribute('aria-label','Category for '+app.name);
      for (const name of categoryNames) select.add(new Option(name,name));
      select.value = app.category;
      select.onchange = () => changeCategory(app,select);
      row.append(element('span',app.name),element('strong',duration(app.seconds)),bar(app.seconds,total),select);
      list.append(row);
    }
  }
  function renderScreen() {
    const days = visibleDays();
    $('screen-time-results').hidden = !days.length;
    $('screen-time-empty').hidden = Boolean(days.length);
    if (!days.length) return;
    const latest = days.at(-1);
    const total = days.reduce((sum,day) => sum+day.seconds,0);
    const groups = categoryTotals(appTotals(days));
    if (category && !groups.some(([name]) => name===category)) {
      category = '';
      screenFocus.key = 'filtered';
    }
    const [top,seconds] = groups.find(([name]) => name===category) || groups[0] || ['—',0];
    overview('screen-time',[
      ['Latest day',duration(latest.seconds),dayLabel(latest.day)],
      ['Daily average',duration(total/days.length),days.length+' recorded '+(days.length===1 ? 'day' : 'days')],
      [top,compactTime(seconds/days.length)+' / day',share(seconds,total)+' of reported time']
    ]);
    renderCategories(groups,total);
    const name = category || 'Social media';
    const history = exports.filter(day => day.device===device.value);
    const trend = activitySeries(history,name).filter(day => day.day>=visibleStart);
    renderWeek(trend);
    const lines = [
      {key:'seconds',name:'All activity',color:'var(--chart-asleep, #355977)',averageKey:'totalAverage'},
      {key:'filtered',name,color:'var(--chart-wake, #345b47)',averageKey:'filteredAverage'}
    ];
    if (name==='Social media') {
      lines.push({key:'remaining',name:'Non-social media',color:'var(--chart-rem, #585bb6)',averageKey:'remainingAverage'});
    }
    const title = name+' by day';
    $('screen-time-chart-title').textContent = title;
    drawChart($('screen-time-chart'),trend,lines,{
      label:title,format:duration,fitWidth:true,axisFormat:compactTime,focus:screenFocus,
      caption:'The 7-day average follows the highlighted line and uses recorded days in the week ending on each date.'
    });
    const selected = dayChoice.value;
    dayChoice.replaceChildren(new Option('All days in view','all'));
    for (const day of [...days].reverse()) dayChoice.add(new Option(dayLabel(day.day),day.day));
    dayChoice.value = selected==='all' || days.some(day => day.day===selected) ? selected : latest.day;
    renderApps();
  }
  async function loadScreen() {
    const id = ++screenRequest;
    message('screen-time','Loading Screen Time…');
    if (screenRange.range.value==='7') screenRange.dates();
    const start = screenRange.start.value;
    // Include the six preceding days for the first visible average only.
    const lookback = new Date(start+'T12:00:00');
    lookback.setDate(lookback.getDate()-6);
    const dates = new URLSearchParams({start:dayKey(lookback),end:screenRange.end.value});
    try {
      const result = await api('/api/screen-time?'+dates);
      if (id!==screenRequest) return;
      visibleStart = start;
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
      categoryNames = result.categories;
      exports = result.days.map(day => ({
        ...day,seconds:day.apps.reduce((sum,app) => sum+app.seconds,0),
        apps:day.apps.map(app => ({...app,category:result.app_categories[app.name]}))
      }));
      renderScreen();
    } catch (error) {
      if (id===screenRequest) message('screen-time',error.message,true);
    }
  }
  device.onchange = renderScreen;
  dayChoice.onchange = renderApps;
  $('screen-time-clear').onclick = () => selectCategory('');
  $('screen-time-more').onclick = () => {
    showAllCategories = !showAllCategories;
    renderScreen();
  };
  if (chart) $('screen-time-refresh').onclick = loadScreen;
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
