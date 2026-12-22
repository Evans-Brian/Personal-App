(() => {
  const $ = id => document.getElementById(id);
  const form = $('add-game-form');
  const list = $('games-list');
  let ready = false;
  let busy = false;

  function status(message, error = false) {
    const element = $('games-status');
    element.textContent = message;
    element.classList.toggle('error', error);
  }

  function lock(value) {
    busy = value;
    form.querySelectorAll('input, button').forEach(field => field.disabled = value || !ready);
    list.querySelectorAll('button').forEach(button => button.disabled = value);
  }

  function gameLink(value) {
    try {
      const url = new URL(value);
      if (['http:', 'https:'].includes(url.protocol)) return url;
    } catch {}
    return null;
  }

  function render(games) {
    list.replaceChildren();
    if (!games.length) {
      const empty = document.createElement('li');
      empty.textContent = 'Your list is empty. Add a game below.';
      list.append(empty);
    }
    for (const game of games) {
      const row = document.createElement('li');
      row.className = 'game-row';
      const details = document.createElement('div');
      const url = gameLink(game.url);
      const title = document.createElement(url ? 'a' : 'strong');
      title.textContent = game.name;
      details.append(title);
      if (url) {
        title.href = url.href;
        title.target = '_blank';
        title.rel = 'noopener noreferrer';
        const domain = document.createElement('small');
        domain.textContent = url.hostname;
        details.append(domain);
      }
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', 'Remove ' + game.name);
      remove.disabled = busy;
      remove.onclick = () => {
        if (!busy && confirm('Remove ' + game.name + ' from your games list?')) {
          update({action: 'remove', id: game.id}, 'Game removed.');
        }
      };
      row.append(details, remove);
      list.append(row);
    }
  }

  async function load() {
    if (busy || location.hash !== '#games') return;
    lock(true);
    status('Loading games…');
    try {
      const response = await fetch('/api/games');
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'Could not load games.');
      ready = true;
      render(data.games);
      status('');
    } catch (error) {
      status(error.message, true);
    } finally {
      lock(false);
    }
  }

  async function update(payload, message) {
    if (busy || !ready) return;
    lock(true);
    status('Saving…');
    try {
      const response = await fetch('/api/games', {
        method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'Could not save the games list.');
      render(data.games);
      if (payload.action === 'add') form.reset();
      status(message);
    } catch (error) {
      status(error.message, true);
    } finally {
      lock(false);
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (busy || !ready || !$('game-name').value.trim()) return;
    update({action: 'add', id: crypto.randomUUID(), name: $('game-name').value, url: $('game-url').value}, 'Game saved.');
  });
  window.addEventListener('hashchange', load);
  load();
})();
