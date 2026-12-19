import re
import unittest
from local_focus import candidate_ok, relevant, quote_start


class FocusTest(unittest.TestCase):
    def test_billing_context(self):
        q = '用户是否取消了订阅？'
        self.assertFalse(candidate_ok('取消与续订', 'They cancelled the show!', q))
        self.assertTrue(candidate_ok('取消与续订', 'I thought I cancelled my subscription.', q))
        self.assertTrue(candidate_ok('取消与续订', 'I have not cancelled my account.', q))

    def test_quotation(self):
        cues = relevant('比较退换货和佩戴不适的情况')
        text = 'Other products are popular. ' * 10 + 'My ears hurt after the first day.'
        start = quote_start(text, 'popular', cues)
        self.assertIn('ears hurt', text[start:start+190])
        self.assertFalse(any(re.search(c[2], 'I lost a bud and need a replacement.') for c in cues))

    def test_no_forced_context(self):
        self.assertEqual(relevant('用户提到了什么？'), [])
        self.assertEqual(quote_start('No support', 'support', []), 0)
