"""Private list of games and links in the journal vault."""
import json
import os
import tempfile
import threading
from pathlib import Path
from urllib.parse import urlsplit
from uuid import UUID


class Games:
    def __init__(self, vault):
        self.vault = Path(vault).resolve()
        self.path = self.vault / 'Games' / 'games.json'
        self.lock = threading.Lock()

    def read(self):
        if not self.path.resolve().is_relative_to(self.vault):
            raise ValueError('Games storage must stay in the vault.')
        return json.loads(self.path.read_text(encoding='utf-8')) if self.path.exists() else {'games': []}

    @staticmethod
    def game(data, identifier):
        name = data.get('name')
        url = data.get('url', '')
        if not isinstance(name, str) or not name.strip() or len(name) > 200:
            raise ValueError('Enter a game name (up to 200 characters).')
        if not isinstance(url, str) or len(url) > 2000:
            raise ValueError('Enter a link of up to 2,000 characters.')
        url = url.strip()
        if url:
            parts = urlsplit(url)
            if (parts.scheme not in ('http', 'https') or not parts.hostname or parts.username is not None
                    or any(char.isspace() or ord(char) < 32 or char == '\\' for char in url)):
                raise ValueError('Enter a valid HTTP or HTTPS link.')
        return {'id': identifier, 'name': name.strip(), 'url': url}

    def update(self, data):
        identifier = data.get('id')
        if not isinstance(identifier, str):
            raise ValueError('Missing game ID.')
        UUID(identifier)
        action = data.get('action')
        with self.lock:
            current = self.read()
            games = current['games']
            existing = next((game for game in games if game['id'] == identifier), None)
            if action == 'add':
                record = self.game(data, identifier)
                if existing:
                    if existing != record:
                        raise ValueError('This game ID was already saved with different content.')
                    return current
                if any(game['name'].casefold() == record['name'].casefold() and game['url'] == record['url'] for game in games):
                    return current
                games.append(record)
            elif action == 'remove':
                if existing is None:
                    return current
                games.remove(existing)
            else:
                raise ValueError('Unknown Games action.')

            self.path.parent.mkdir(parents=True, exist_ok=True)
            fd, temporary = tempfile.mkstemp(prefix='.games-', suffix='.tmp', dir=self.path.parent)
            try:
                with os.fdopen(fd, 'w', encoding='utf-8') as handle:
                    json.dump(current, handle, ensure_ascii=False, indent=2)
                    handle.flush()
                    os.fsync(handle.fileno())
                os.replace(temporary, self.path)
            finally:
                if os.path.exists(temporary):
                    os.unlink(temporary)
            return current
