"""Product-target admission counterexamples; no model fixture can turn a role into core."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'analytics_core'))
from analysis_core import Config, InputDocument, Study
from analysis_core.admission import prepare


def document(text, title='', group=''):
    return InputDocument('reddit', 'reddit', 'admission-test', 'post', text, title=title, group=group)


def test_cursor_product_mentions_survive_spoilers_and_reject_another_ide_caret():
    docs = [document('>!AI agents: Claude or Cursor can caption a video for you.!<'),
            document('The text box loses focus. It should keep the cursor right after the mention tag.', title='Bug in another AI IDE'),
            document('This is all.', title='Anybody have a legacy billing account?', group='cursor'),
            document('I use Cursor for coding. In another IDE the cursor position is broken.'),
            document('An AI plugin puts a flag at the 3d cursor. Move the cursor on the object.'),
            document('I aggregated information with AI. Press A with the cursor on an enemy.')]
    pairs, _ = prepare(docs, ('cursor',))
    assert 'Cursor can caption' in pairs[0][1]['focus']
    assert not pairs[1][1]['focus']
    assert pairs[1][1]['method'] == 'context:cursor_caret_only'
    assert pairs[2][1]['method'] == 'trusted_product_community'
    assert 'legacy billing' in pairs[2][1]['focus']
    assert 'Cursor for coding' in pairs[3][1]['focus']
    assert 'cursor position' not in pairs[3][1]['focus']
    assert not pairs[4][1]['focus'] and not pairs[5][1]['focus']
    combined, _ = prepare([document('Claude Code helps me maintain a codebase.')], ('Cursor', 'Claude Code'))
    assert combined[0][1]['focus'], 'disambiguation must not erase another explicitly selected product'


def test_manual_grinder_equivalents_and_models_require_actual_category_support():
    docs = [document('My hand grinder C40 makes coffee too slowly.'),
            document('I own a Comandante C40 manual grinder for coffee.', group='pourover'),
            document('I used to have C40. Is the new burr quieter?', title='Comandante C40 alternatives', group='pourover'),
            document('This portable blender grinds fruit.', group='kitchen'),
            document('Travel coffee grinder, spare pumps and containers are in the drawer.', title='Kitchen storage'),
            document('Grinder: Comandante C40\nWater: DIY minerals\nRecipe: 15g coffee and 240g water.', group='pourover')]
    pairs, aliases = prepare(docs, ('portable coffee grinder',), ['Comandante C40', 'Borosil blender'])
    assert 'Comandante C40' in aliases
    assert 'Borosil blender' not in aliases
    assert all(pairs[i][1]['focus'] for i in (0, 1, 2))
    assert not pairs[3][1]['focus']
    assert pairs[4][1]['method'] == 'context:incidental_inventory'
    assert pairs[5][1]['method'] == 'context:incidental_equipment'
    other, _ = prepare([document('Recipe for coffee.\nComandante C40 22 clicks.\nThe dripper stalled.', group='pourover'),
                        document('My manual coffee grinder for instance inflates the step count.', title='Fitness tracker step count')],
                       ('manual coffee grinder', 'Comandante C40'))
    assert other[0][1]['method'] == 'context:incidental_equipment'
    assert other[1][1]['method'] == 'context:incidental_example'


def test_stationary_storage_stays_adjacent_and_existing_study_version_keeps_old_behavior():
    seeds = ('portable power station', 'EcoFlow')
    fixed = document('My EcoFlow home battery uses HomeWizard to charge from the grid.', title='Home storage')
    portable = document('My EcoFlow portable power station runs a microwave in the truck.')
    pairs, _ = prepare([fixed, portable], seeds)
    assert pairs[0][1]['method'] == 'context:adjacent_fixed_storage'
    assert not pairs[0][1]['focus']
    assert pairs[1][1]['focus']
    old = Study.ingest([fixed], data_version='stable-input', config=Config(seeds=seeds, identity_only=True))
    modern = Study.ingest([fixed], data_version='stable-input', config=Config(seeds=seeds, identity_only=True, admission_version=2))
    assert len(old.core) == 1 and len(modern.core) == 0
    assert old.id != modern.id
    assert old.id == Study.ingest([fixed], data_version='stable-input', config=Config(seeds=seeds, identity_only=True)).id
    qualified, aliases = prepare([document('Anker Solix C1000 solar panel compatibility.'),
                                   document('Anker Solix Solarbank home storage.'),
                                   document('Anker Solix S5000 for home backup.')], seeds, ['Anker Solix'])
    assert 'Anker Solix' in aliases and qualified[0][1]['focus']
    assert not qualified[1][1]['focus']
    assert qualified[2][1]['method'] == 'context:unconfirmed_power_model', 'one portable model must not qualify every product of the brand'
    ordinary, aliases = prepare([document('Office work uses an EcoFlow Delta 2.')], seeds, ['office work'])
    assert 'office work' not in aliases and ordinary[0][1]['focus']


def test_admission_does_not_depend_on_display_grouping():
    item = document('This handgrinder is easy to carry.', group='pourover')
    configs = [Config(seeds=('portable coffee grinder',), admission_version=2, identity_only=True, group_by=group)
               for group in ('group', 'dataset', 'source', 'kind')]
    assert [len(Study.ingest([item], data_version='same-source', config=config).core) for config in configs] == [1, 1, 1, 1]


def test_open_ear_idiom_is_not_an_audio_product_mention():
    pairs, _ = prepare([document('Remi would be an open ear to the responsibilities and expectations placed on her.'),
                        document('I want something open ear when running alone.'),
                        document('Open-ear options?', group='headphoneadvice'),
                        document('I want open-ear clips for short calls.'),
                        document('Tozo open ear buds for sale.'),
                        document('New AirPods with the open-ear design.')], ('open ear', 'Shokz'))
    assert pairs[0][1]['method'] == 'context:unconfirmed_audio_context'
    assert all(pair[1]['focus'] for pair in pairs[1:])


def test_topic_representatives_do_not_repeat_crossposted_passages_or_merge_counts():
    from dataclasses import replace
    from analysis_core.structure import representatives
    first = document('Headphones feel comfortable.')
    docs = [replace(first, document_id=str(i), thread_id=str(i)) for i in range(3)]
    docs.append(replace(first, document_id='other', thread_id='other', text='Headphones leak sound in the office.'))
    study = Study.ingest(docs, data_version='crossposts', config=Config(seeds=('headphones',), identity_only=True, admission_version=2))
    assert len(study.core) == 4
    chosen = representatives(study, [(i, 1 - i*.1) for i in study.core])
    assert len(chosen) == 2
    assert len({row['excerpt'] for row in chosen}) == 2
