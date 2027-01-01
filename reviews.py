"""Read-only views over the journal, completion archive and local measurements."""
from collections import defaultdict
from datetime import date, timedelta

from sleep_analysis import analyze, caffeine_log, metadata
from task_edits import SECONDARY, decisions
from task_history import completions, evening_tasks, plans


def next_day(journal, day):
    journal.path(day)
    if day == '9999-12-31':
        raise ValueError('Choose an earlier date.')
    return (date.fromisoformat(day) + timedelta(days=1)).isoformat()


def planned(sections):
    """Merge unreviewed morning additions with the saved checklist order."""
    remaining = plans(sections['morning'])
    for task in evening_tasks(sections['evening']):
        name = task.get('original', task['text'])
        if not task.get('followup') and name in remaining:
            remaining.remove(name)
        yield task
    for name in remaining:
        yield {'text': name, 'done': False}


def upcoming_tasks(journal, day):
    tomorrow = next_day(journal, day)
    # Applying today's decisions also removes tasks brought back ahead of time.
    rows = journal.carryover(tomorrow, postponed=True)
    for note in journal.read_range(tomorrow, '9999-12-31'):
        choices = decisions(note['sections']['morning'])
        for task in planned(note['sections']):
            if task['done'] or task.get('deleted'):
                continue
            key = note['date'] + ':' + task['text']
            action = choices.get(key, '')
            if action in ('Deleted', 'Completed'):
                continue
            due = action[14:] if action.startswith('Skipped until ') else task.get('cooldown')
            rows.append({'text': task['text'], 'source': note['date'], 'due': due or note['date']})
    return {'tasks': sorted(rows, key=lambda row: row['due'])}


def weekly_review(journal, day):
    journal.path(day)
    target = date.fromisoformat(day)
    first = target - timedelta(days=target.weekday())
    if first > date.max - timedelta(days=6):
        raise ValueError('Choose an earlier week.')
    start, end = first.isoformat(), (first + timedelta(days=6)).isoformat()
    ratings = {item['date']: item.get('productive') for item in journal.history()}
    days = {}
    for i in range(7):
        key = (first + timedelta(days=i)).isoformat()
        days[key] = {'day': key, 'productive': ratings.get(key), 'planned': 0, 'completed': [], 'deferred': 0}
    # Keep the archive as an audit trail, but don't count reopened tasks as done.
    for task in completions(journal).values():
        if task['completed'] in days:
            days[task['completed']]['completed'].append(task['text'])
    deferred = defaultdict(list)
    origins = {}
    for note in journal.read_range('0001-01-01', end):
        key, sections = note['date'], note['sections']
        choices = decisions(sections['morning'])
        # A newly assigned list or an edited title does not reset the count.
        for source, action in choices.items():
            if isinstance(action, str) and action.startswith('Added to '):
                optional = action in ('Added to Secondary Tasks', 'Added to if-time')
                dest = key + ':' + (SECONDARY if optional else '') + source[11:].removeprefix(SECONDARY)
                origins[dest] = origins.get(source, source)
        skips = {s for s, action in choices.items() if isinstance(action, str) and action.startswith('Skipped ')}
        for task in planned(sections):
            if task.get('deleted'):
                continue
            identity = key + ':' + task['text']
            original = key + ':' + task.get('original', task['text'])
            origins[identity] = origins.get(original, original)
            if key in days:
                days[key]['planned'] += 1
            if task.get('cooldown') and not task['done']:
                skips.add(identity)
        for source in sorted(skips):
            origin = origins.get(source, source)
            if deferred[origin] and deferred[origin][-1][0] == key:
                continue
            deferred[origin].append((key, source[11:].removeprefix(SECONDARY)))
            if key in days:
                days[key]['deferred'] += 1
    repeats = [{'text': events[-1][1], 'count': len(events), 'last': events[-1][0],
                'week': sum(when >= start for when, _ in events)}
               for events in deferred.values() if len(events) > 1 and events[-1][0] >= start]
    return {'start': start, 'end': end, 'days': list(days.values()),
            'repeated': sorted(repeats, key=lambda row: -row['count'])}


def insight_days(journal, store, screen, cutoff, start, end):
    """Return numeric observations only. Unknown values never stand in for 'no'."""
    journal.path(start)
    through = next_day(journal, end)
    if start > end or (date.fromisoformat(end) - date.fromisoformat(start)).days > 365:
        raise ValueError('Choose up to a year of dates.')
    days = defaultdict(dict)
    for row in journal.history():
        key = row['date']
        if not start <= key <= end:
            continue
        habits = metadata(journal, key, 'evening', 'evening-habits')
        intake, late = caffeine_log(habits)
        alcohol = habits.get('drank_alcohol')
        medication = habits.get('medication_taken')
        walk = journal.read(key)['morning_walk']
        days[key].update(productive=row.get('productive'), satisfaction=row.get('good'),
                         first=row.get('first_productivity_minutes'),
                         walk=int(walk) if walk is not None else None,
                         alcohol=int(alcohol) if isinstance(alcohol, bool) else None,
                         medication=int(medication) if isinstance(medication, bool) else None,
                         late=int(late) if late is not None else None,
                         caffeine=int(intake[:2])*60 + int(intake[3:]) if intake and intake != 'none' else None)
    if not cutoff or through >= cutoff:
        for night in analyze(store, journal, start, through, analysis_start=cutoff)['nights']:
            sleep = {'sleep': night['all_sleep_minutes'], 'awake': night['overnight_awake_minutes'],
                     'latency': night['latency_minutes'], 'score': night['sleep_score']}
            if night['day'] <= end:
                days[night['day']].update(sleep)
            # Pair a 2 a.m. bedtime with the preceding waking day's habits.
            waking = night['caffeine_day']
            if start <= waking <= end and 'night' not in days[waking]:
                days[waking]['night'] = night['day']
                days[waking].update({'next_' + k: v for k, v in sleep.items()})
    usage = screen.read(start, end)
    device = next((d for d in usage['devices'] if d.casefold() == 'iphone'), next(iter(usage['devices']), None))
    for row in usage['days']:
        if row['device'] != device:
            continue
        apps = row['apps']
        days[row['day']].update(screen=sum(a['seconds'] for a in apps) / 60,
                               social=sum(a['seconds'] for a in apps
                                          if usage['app_categories'].get(a['name']) == 'Social media') / 60)
    return {'days': [{'day': key, **values} for key, values in sorted(days.items())], 'device': device}
