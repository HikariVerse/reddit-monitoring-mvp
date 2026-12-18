import unittest
from claims import classify

class TestRelations(unittest.TestCase):
    def test_missing_condition(self):
        for missing in ('场景','动因','对象'):
            f=dict(mode='已行动')
            own='I switched because of battery life in marathons'
            slots={'动因':'because of battery life','场景':'marathons','对象':'I switched'}
            slots[missing]='unrelated text'
            classify(f,own,['支持','','I switched','',slots],list(slots))
            self.assertEqual(f['exclude'],'旁证')

    def test_negative(self):
        f=dict(mode='已行动')
        classify(f,'I never switched',['支持','','I never switched','',{}],[])
        self.assertEqual(f['mode'],'待核')
        self.assertEqual(f['exclude'],'待核')

    def test_mismatched_subtype(self):
        f=dict(mode='已行动')
        classify(f,'I cancelled Basic. Never had Plus.',['反向','未持有目标版本','I cancelled Basic','',{}],['版本'])
        self.assertEqual(f['exclude'],'反向')

if __name__=='__main__':unittest.main()
