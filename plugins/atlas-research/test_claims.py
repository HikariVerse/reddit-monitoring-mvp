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

    def test_action_excludes_another_version_even_if_verifier_approved(self):
        own='I cancelled Basic. I never had the Plus plan.'
        for product,expected in [('Plus','待核'),('Basic','支持')]:
            f=dict(mode='已行动',object=product)
            classify(f,own,['支持','','I cancelled Basic','',{'版本':product}],['版本'])
            self.assertEqual(f['relation']['role'],expected)

    def test_intention_cannot_prove_completion(self):
        own='I decided to buy a ticket'
        f=dict(mode='意向',argument='本人已购买车票')
        classify(f,own,['支持','',own,'',{}],[])
        self.assertEqual(f['exclude'],'待核')

    def test_other_product_in_same_sentence(self):
        own='I returned my Aero and kept my Sail.'
        for product,expected in [('Aero','支持'),('Sail','待核')]:
            f=dict(mode='已行动',object=product)
            classify(f,own,['支持','',own,'',{}],[])
            self.assertEqual(f['relation']['role'],expected)

    def test_mismatched_subtype(self):
        f=dict(mode='已行动')
        classify(f,'I cancelled Basic. Never had Plus.',['反向','未持有目标版本','I cancelled Basic','',{}],['版本'])
        self.assertEqual(f['exclude'],'反向')
        self.assertEqual(f['admission'],'counter')

    def test_decoupled_admission_tiers(self):
        f_sup=dict(mode='亲测',object='Kobo')
        classify(f_sup,'I love my Kobo screen',['支持','直接亲测','','',{}],[])
        self.assertEqual(f_sup['admission'],'primary')
        self.assertNotIn('exclude',f_sup)

        f_ctx=dict(mode='观点',object='Kindle')
        classify(f_ctx,'Kindle is okay for comics',['旁证','相关参考','','',{}],[])
        self.assertEqual(f_ctx['admission'],'contextual')
        self.assertEqual(f_ctx['exclude'],'旁证')

        f_cnt=dict(mode='亲测',object='Sourdough')
        classify(f_cnt,'I still feed my starter by hand every week',['反向','未转用自动喂养机','','',{}],[])
        self.assertEqual(f_cnt['admission'],'counter')
        self.assertEqual(f_cnt['exclude'],'反向')

    def test_snap_proof_preserves_exact_quote_slice(self):
        from claims import snap_proof
        quote='Battery life dropped after   Three Months of daily use'
        snapped=snap_proof('dropped after three months',quote)
        self.assertEqual(snapped,'dropped after   Three Months')
        self.assertIn(snapped,quote)
        self.assertEqual(snap_proof('completely unrelated text',quote),'')

if __name__=='__main__':unittest.main()
