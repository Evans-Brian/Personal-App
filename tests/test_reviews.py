import json
import tempfile
import unittest
from pathlib import Path
from urllib.parse import quote

from journal import Conflict, Journal, PROMPTS
from oura import OuraStore
from reviews import upcoming_tasks, weekly_review, insight_days
from screen_time import ScreenTimeStore

DAY = '2026-09-17'
HEADING = '### Morning plans — evening check-in\n\n'


class ReviewsTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.j = Journal(Path(temp.name) / 'vault')
        self.store = OuraStore(Path(temp.name) / 'scratch.db')
        self.screen = ScreenTimeStore(self.store)

    def save(self, day, period, body):
        return self.j.save(day, period, body, self.j.read(day)['revision'])

    def change(self, day=DAY, **patch):
        return self.j.change_tasks(day, self.j.read(day)['revision'], patch)

    def test_isolated_task_edit_then_undo_without_a_phantom_completion(self):
        morning = PROMPTS['morning'].replace('### Priority Tasks', '### Priority Tasks\n\n- Read')
        self.save(DAY, 'morning', morning)
        self.save(DAY, 'evening', PROMPTS['evening'] + 'My reflection.\n<!-- evening-habits: %7B%7D -->\n')
        before = self.j.read(DAY)
        edit = self.change(checklist=HEADING+'- [x] Read\n\n')
        self.assertEqual(edit['sections']['morning'], before['sections']['morning'])
        self.assertTrue(edit['sections']['evening'].endswith(before['sections']['evening']))
        self.assertEqual([r['text'] for r in self.j.task_history()], ['Read'])
        self.assertEqual(self.j.carryover('2026-09-18')['items'], [])
        undo = self.change(undo=edit['undo'])
        self.assertEqual(undo['markdown'], before['markdown'])
        self.assertEqual(self.j.task_history(), [])
        self.assertEqual(self.j.carryover('2026-09-18')['items'], ['Read'])
        with self.assertRaises(Conflict):
            self.change(undo=edit['undo'])

    def test_stale_changes_and_undo_cannot_replace_writing(self):
        revision = self.j.read(DAY)['revision']
        edit = self.change(append='A')
        self.save(DAY, 'evening', 'Written on another device')
        for rev, body in [(revision, {'append': 'B'}), (edit['revision'], {'undo':edit['undo']})]:
            with self.assertRaises(Conflict):
                self.j.change_tasks(DAY, rev, body)
        with self.assertRaises(Conflict):
            self.change(undo=edit['undo'])
        self.assertIn('Written on another device', self.j.read(DAY)['sections']['evening'])

    def test_completed_archive_keeps_prior_history(self):
        self.save('2026-09-12', 'evening', HEADING+'- [x] Earlier\n')
        self.save('2026-09-12', 'evening', HEADING+'- [ ] Earlier\n')
        edit = self.change(checklist=HEADING+'- [x] Today\n\n')
        self.change(undo=edit['undo'])
        self.assertEqual([t['text'] for t in self.j.task_history()], ['Earlier'])

    def test_reopening_keeps_archive_and_excludes_from_weekly_count(self):
        self.change(append='Check route')
        self.change(checklist=HEADING+'- [x] Check route\n\n')
        self.change(checklist=HEADING+'- [ ] Check route\n\n')
        self.assertEqual(self.j.task_history()[0]['text'], 'Check route')
        self.assertEqual(weekly_review(self.j, DAY)['days'][3]['completed'], [])

    def test_carried_notes_survive_cooldown(self):
        meta = quote(json.dumps({'original': 'Repair', 'note':'Bring parts', 'time':'15:00',
                                 'cooldown':'2026-09-19'}))
        self.change(append='Repair',checklist=HEADING+'- [ ] Repair <!-- task-meta: '+meta+' -->\n\n')
        self.assertFalse(self.j.carryover('2026-09-18')['entries'])
        self.assertEqual(upcoming_tasks(self.j,DAY)['tasks'][0]['note'],'Bring parts')
        task = self.j.carryover('2026-09-19')['entries'][0]
        self.assertEqual((task['time'], task['note']),('15:00','Bring parts'))

    def test_custom_notes_and_conflicting_checklist_are_protected(self):
        self.save(DAY, 'morning', '###[custom]\nDo not lose this.\n')
        self.save(DAY, 'evening', HEADING+'- [ ] A\nA paragraph in the checklist.')
        result = self.change(append='[If time] New')
        self.assertIn('Do not lose this.',result['sections']['morning'])
        for patch in ({'checklist':HEADING+'- [x] A\n\n'}, {'append':'A\n## Evening'},
                      {'checklist':'### My notes\n\nOops'}, {'decisions':{'bad':'action'}}):
            with self.assertRaises(ValueError):
                self.change(**patch)
        self.assertEqual(result['revision'], self.j.read(DAY)['revision'])

    def test_upcoming_deduplicates_and_returns_early(self):
        source='2026-09-15:Book tickets'
        self.change('2026-09-15', append='Book tickets')
        self.change('2026-09-16', decisions={source:'Skipped until 2026-09-21'})
        self.change('2026-09-19', append='[If time] Return parcel')
        self.change('2026-09-19', checklist=HEADING+'- [ ] [If time] Return parcel\n- [x] Finished\n\n')
        tasks=upcoming_tasks(self.j, DAY)['tasks']
        self.assertEqual([item['due'] for item in tasks],['2026-09-19','2026-09-21'])
        self.change(append='Book tickets', decisions={source:'Added to Priority Tasks'})
        self.assertEqual([item['text'] for item in upcoming_tasks(self.j, DAY)['tasks']],['[If time] Return parcel'])
        self.assertEqual(self.j.carryover('2026-09-22')['items'].count('Book tickets'),1)

    def test_week_with_legacy_rating_followup_and_repeat_deferrals(self):
        key='2026-09-11:Prepare'
        self.change('2026-09-11',append='Prepare')
        self.change('2026-09-12',decisions={key:'Skipped until 2026-09-15'})
        self.change('2026-09-15',decisions={key:'Added to Secondary Tasks'},append='[If time] Prepare')
        meta=quote(json.dumps({'original':'[If time] Prepare','cooldown':'2026-09-21'}))
        self.change('2026-09-15',checklist=HEADING+'- [ ] Adjusted <!-- task-meta: '+meta+' -->\n\n')
        self.save(DAY,'evening',HEADING+'- [x] Test\n\n### Daily ratings\n\nGood day: 3\nProductive day: 4\n')
        result=weekly_review(self.j,DAY)
        self.assertEqual((result['start'],result['end']),('2026-09-14','2026-09-20'))
        self.assertEqual([d['productive'] for d in result['days']],[None,None,None,8,None,None,None])
        self.assertEqual(result['days'][3]['completed'],['Test'])
        self.assertEqual(result['repeated'],[{'text':'Adjusted','last':'2026-09-15','count':2,'week':1}])
        self.assertEqual(upcoming_tasks(self.j,DAY)['tasks'][0]['due'],'2026-09-21')

    def test_insights_uses_following_night_and_device_and_honors_cutoff(self):
        habits=quote(json.dumps({'drank_alcohol':False,'caffeine_last_intake':'17:30','medication_taken':True}))
        self.save(DAY,'evening','My writing\n<!-- evening-habits: '+habits+' -->')
        self.j.save_morning_walk(DAY, False, self.j.read(DAY)['revision'])
        self.save('2026-09-16','morning','Another reflection')
        for d in [DAY,'2026-09-18']:
            self.store.upsert('sleep',dict(day=d,id=d,type='long_sleep',bedtime_start=d+'T02:00:00-04:00',
                bedtime_end=d+'T09:00:00-04:00',total_sleep_duration=22800,latency=600,time_in_bed=25200))
        for device in ['iPhone','iPad']:
            self.screen.save({'date':DAY,'device':device,'apps':[{'name':'Maps','minutes':15}]})
        self.screen.set_category('Maps','Social media')
        data=insight_days(self.j,self.store,self.screen,'2026-09-18','2026-09-16',DAY)
        self.assertNotIn('writing',json.dumps(data))
        earlier,day=data['days']
        self.assertIsNone(earlier['alcohol'])
        self.assertIsNone(earlier['medication'])
        self.assertEqual(day['medication'],1)
        self.assertIsNone(earlier['walk'])
        self.assertNotIn('next_sleep',earlier)
        self.assertEqual((day['walk'],day['alcohol'],day['late'],day['caffeine']),(0,0,1,1050))
        self.assertEqual((day['screen'],day['social']),(15,15))
        self.assertEqual(day['night'],'2026-09-18')
        self.assertEqual(day['next_sleep'],380)
        self.assertNotIn('sleep',day)
