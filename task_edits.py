"""Small, bounded edits to the Markdown shared by both task views."""
import json
import re
from urllib.parse import quote, unquote

from task_history import TITLES, evening_tasks

CARRY = re.compile(r'^<!-- carry-review: (.*?) -->[ \t]*(?:\r?\n|\Z)')
CHECKLIST = re.compile(r'^### Morning plans — evening check-in[ \t]*\r?\n(?:[ \t]*\r?\n|- \[[ xX]\] [^\r\n]+\r?\n)*')
SECONDARY = '[If time] '


def decisions(text, *, strict=False):
    match = CARRY.match(text)
    if match:
        try:
            value = json.loads(unquote(match[1]))
            if isinstance(value, dict):
                return value
        except ValueError:
            pass
    if strict and '<!-- carry-review:' in text:
        raise ValueError('Review the existing carry-over marker in Markdown before editing tasks.')
    return {}


def append_plan(text, plan, nl):
    if (not isinstance(plan, str) or not plan.removeprefix(SECONDARY).strip() or len(plan) > 1100
            or len(plan.splitlines()) != 1 or '\n' in plan or '\r' in plan or '<!--' in plan):
        raise ValueError('Give the task a short, single-line name.')
    prefix = SECONDARY if plan.startswith(SECONDARY) else ''
    titles = [re.escape(title) for title, group in TITLES if group == prefix]
    heading = r'^### (?:' + '|'.join(titles) + r')[ \t]*(?:\r?\n|\Z)'
    found = list(re.finditer(heading, text, re.M))
    if len(found) > 1:
        raise ValueError('This list has multiple headings. Review the note in Markdown first.')
    if found:
        edge = found[0].end()
        stop = re.search(r'^(?:### |<!-- )', text[edge:], re.M)
        edge += stop.start() if stop else len(text) - edge
        head, tail = text[:edge].rstrip('\r\n'), text[edge:]
    else:
        # A custom note may have no lists. Leave the original writing intact.
        head = text.rstrip('\r\n') + nl * 2 + '### ' + ('Secondary Tasks' if prefix else 'Priority Tasks')
        tail = ''
    return head + (nl * 2 if head.splitlines()[-1].startswith('### ') else nl) + '- ' + plan.removeprefix(prefix) + nl * 2 + tail


def patch_tasks(sections, changes):
    result = {}
    if 'append' in changes or 'decisions' in changes:
        text = sections['morning']
        nl = '\r\n' if '\r\n' in text else '\n'
        if 'append' in changes:
            text = append_plan(text, changes['append'], nl)
        if 'decisions' in changes:
            updates = changes['decisions']
            if not isinstance(updates, dict):
                raise ValueError('Invalid task decisions.')
            choices = decisions(text, strict=True)
            for key, value in updates.items():
                if not re.fullmatch(r'\d{4}-\d{2}-\d{2}:.+', key):
                    raise ValueError('Invalid task reference.')
                if value is None:
                    choices.pop(key, None)
                elif isinstance(value, str) and re.fullmatch(r'Completed|Deleted|Added to (Priority|Secondary) Tasks|Skipped until \d{4}-\d{2}-\d{2}', value):
                    choices[key] = value
                else:
                    raise ValueError('Invalid task action.')
            marker = quote(json.dumps(choices, ensure_ascii=False, separators=(',', ':')), safe='')
            text = '<!-- carry-review: ' + marker + ' -->' + nl + CARRY.sub('', text, count=1)
        result['morning'] = text
    if 'checklist' in changes:
        text = sections['evening']
        nl = '\r\n' if '\r\n' in text else '\n'
        block = changes['checklist']
        if not isinstance(block, str) or (block and not CHECKLIST.fullmatch(block)):
            raise ValueError('Invalid checklist.')
        existing = CHECKLIST.match(text)
        if existing:
            body = text[existing.end():]
            if body and not body.startswith(('### ', '<!-- ')):
                raise ValueError('There is extra writing in the checklist. Review it in Markdown first.')
        else:
            body = text
        if re.search(r'^### Morning plans — evening check-in', body, re.M) or (body.strip() and not body.startswith('### ')):
            raise ValueError('Review the existing checklist in Markdown before editing tasks.')
        if len(evening_tasks(block)) < len(evening_tasks(text)):
            raise ValueError('A task was missing from this change. Reload the day and try again.')
        result['evening'] = block.replace('\r\n', '\n').replace('\n', nl) + body
    if not result or any(len(body) > 200_000 for body in result.values()):
        raise ValueError('Invalid or oversized task change.')
    return result
