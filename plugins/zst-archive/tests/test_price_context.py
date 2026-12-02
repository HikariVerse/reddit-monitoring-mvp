"""Actual quotation counterexamples; legacy prices keep their original behavior."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'analytics_core'))
from research.semantics import prices
from analysis_core import Config, Filters, InputDocument, Study
from analysis_core.semantic import price


def extract(text):
    return prices(text, {}, [], contextual=True)


def test_plural_deals_and_two_model_quotes_bind_separately_and_keep_bundle():
    text = 'Best deals I can see are Ecoflow Delta 3 for £360 or DJI Power 2000 with an extra battery is £999.'
    rows = extract(text)
    assert [(row['value'], row['currency'], row['kind']) for row in rows] == [(360., 'GBP', '折扣'), (999., 'GBP', '标价')]
    assert rows[0]['target_id'] == 'surface:ecoflow delta 3'
    assert rows[1]['target_id'] == 'surface:dji power 2000:bundle:with an extra battery'
    assert all(text[row['start']:row['end']] == row['raw'] for row in rows)
    assert all(row['kind'] == '未分类' for row in prices(text, {}, [])), 'v1/v2 replay does not silently get new facts'


def test_clause_boundaries_keep_budget_payment_and_currency_independent():
    rows = extract('My budget for Ecoflow Delta 3 is EUR 500 and I bought Jackery Explorer 1000 for USD 700.')
    assert [(row['kind'], row['currency']) for row in rows] == [('预算', 'EUR'), ('实付', 'USD')]
    assert rows[0]['target_id'] != rows[1]['target_id']
    assert extract('Ecoflow Delta 3 is $500.')[0]['currency'] == 'unknown_dollar', 'country is not inferred from a brand'
    assert all(row['target_id'] is None for row in extract('Both Ecoflow Delta 3 and DJI Power 2000 cost £500 in total.'))
    assert all(row['target_id'] is None for row in extract('I bought Ecoflow Delta 3 and DJI Power 2000 for GBP 500.'))


def test_periods_and_range_endpoints_do_not_become_two_purchase_prices():
    rows = extract('ChatGPT Plus subscription is EUR 20/month. My budget for Jackery Explorer 1000 is £300-400.')
    assert rows[0]['period'] == 'monthly'
    assert (rows[1]['value'], rows[1]['upper'], rows[1]['kind']) == (300., 400., '预算')
    quote = extract('ChatGPT Plus is EUR 20 per month.')[0]
    assert (quote['kind'], quote['period']) == ('标价', 'monthly'), 'billing period alone does not define the amount role'


def test_unknown_merchant_quotes_and_weights_do_not_invent_product_targets():
    rows = extract('Argos £800, Jackery Direct £419. I can lift 20 pounds.')
    assert len(rows) == 2
    assert rows[0]['target_id'] is None
    assert rows[1]['target_id'] is None
    assert extract('The general repair fund was EUR 100.')[0]['kind'] == '未分类'


def test_price_upgrade_has_a_distinct_study_identity_and_keeps_legacy_id():
    rows = [InputDocument('reddit', 'reddit', 'prices', 'one', 'Ecoflow Delta 3 is GBP 360.')]
    old = Study.ingest(rows, data_version='prices', config=Config(admission_version=2))
    new = Study.ingest(rows, data_version='prices', config=Config(admission_version=3))
    assert old.id != new.id
    assert Study.ingest(rows, data_version='prices', config=Config(admission_version=2)).id == old.id


def test_price_cohorts_use_amount_counts_and_precise_members_without_pooling_unknown_targets():
    texts = ['Best deals Ecoflow Delta 3 for £360.', 'Ecoflow Delta 3 is GBP 400.', 'Budget for Jackery Explorer 1000 is EUR 300-500.',
             'My general budget is EUR 900.']
    rows = [InputDocument('reddit', 'reddit', 'price-test', str(i), text, group='power') for i, text in enumerate(texts)]
    study = Study.ingest(rows, config=Config(admission_version=3), data_version='price-test')
    study._artifacts['semantic_signals'] = {i: {'prices': extract(text)} for i, text in enumerate(texts)}
    state, _, output = price(study, 'MI24', list(study.core), Filters())
    assert state == 'exploratory'
    assert output['omitted_mentions'] == 1
    assert sum(cohort['observations'] for cohort in output['cohorts']) == 4, 'two range endpoints remain separate amount roles'
    assert {cohort['amount_role'] for cohort in output['cohorts']} == {'point', 'low', 'high'}
    assert all(cohort['target'] != 'unresolved_target' for cohort in output['cohorts'])
    for cohort in output['cohorts']:
        assert sum(bucket['mentions'] for bucket in cohort['buckets']) == cohort['observations']
        evidence = study.resolve_evidence(cohort['evidence_ref'])
        assert evidence['total'] == cohort['documents']
        assert all(item['document_id'] != study.rows[3]['document_id'] for item in evidence['items'])
