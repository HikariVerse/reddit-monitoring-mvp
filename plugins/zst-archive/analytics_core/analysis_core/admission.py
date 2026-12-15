"""Versioned research admission: distinguish product mentions from nearby subject matter.

Version 1 remains untouched for saved studies. These rules prepare normalized passages;
they never change source text, manufacture an opinion, or promote an embedding score alone.
"""
import re

from research import features, relevance, semantics


COFFEE = re.compile(r'coffee|espresso|pourover|pour.over|aeropress|咖啡|手冲', re.I)
HAND_GRINDER = re.compile(r'\b(?:(?:hand|manual|travel|portable)\s*(?:coffee\s*)?grinders?|handgrinders?)\b|手摇磨豆机|手动磨豆机', re.I)
FIXED_STORAGE = re.compile(r'\b(?:solarbank|balcony|grid.tied|home battery|home storage|homewizard|transfer switch|rv\s*5|5000ac)\b|屋顶|阳台储能', re.I)
PORTABLE_STATION = re.compile(r'\b(?:portable|power station|delta\s*\d|river\s*\d|explorer\s*\d|ac(?:70|180|200)|elite\s*100|camping|cpap)\b|便携|户外电源', re.I)
CURSOR_CARET = re.compile(r'\b(?:mouse|caret|pointer|pointer-events|css|hover(?:ing)?|trackpad|touchpad|text box|insertion|[23]d\s+cursor|cursor\s*:\s*(?:pointer|default|grab|none|text|wait)|cursor\s+(?:right|after|before|position|placement|toward|directly|on|at|over|location|blink|beam|block|shape|speed|size|moves?|jumps?|lands?)|(?:move|keep|place)\s+(?:the\s+)?cursor)\b', re.I)
CURSOR_PRODUCT = re.compile(r'\bcursor\s+(?:ai|ide|editor|pro|ultra|subscription|billing|composer|tab)|\bcursor\.(?:com|sh)|\b(?:using|use|with|in|from|supports?)\s+cursor\b', re.I)
CURSOR_NOISE_SUBS = {'web_design', 'css', 'frontend', 'html', 'photoshop', 'blender', 'gaming', 'pcgaming'}
RING_NOISE_RE = re.compile(
    r'\b(?:elden\s+ring|lord\s+of\s+the\s+rings?|ring\s+of\s+power|wedding\s+ring|engagement\s+ring|diamond\s+ring|ring\s+finger|boxing\s+ring|wrestling\s+ring|phone\s+ring(?:ing|s)?|ringtone|ring\s+light|key\s*ring|o-?ring|piston\s+ring|napkin\s+ring|onion\s+rings?)\b',
    re.I,
)
RING_PRODUCT_CTX_RE = re.compile(
    r'\b(?:oura|ultrahuman|ringconn|smart\s*ring|doorbell|camera|alarm|chime|motion\s+detect|protect\s+plan|subscription|sleep\s+track|hrv|battery)\b|智能戒指|门铃|摄像头',
    re.I,
)


def _compile_exclusion_re(terms) -> re.Pattern[str] | None:
    parts = []
    for raw in terms or ():
        t = str(raw or '').strip()
        if not t:
            continue
        esc = re.escape(t)
        if any('\u4e00' <= ch <= '\u9fff' for ch in t):
            parts.append(esc)
        else:
            parts.append(rf'(?<![a-z0-9]){esc}(?![a-z0-9])')
    return re.compile('|'.join(parts), re.I) if parts else None


def normalize(text):
    # Reddit spoilers and blockquotes contain source text, not HTML instructions.
    # The old normalizer erased entire quoted lines, including valid target mentions.
    preserved = re.sub(r'(?m)^\s*>!?\s?', '', text or '').replace('!<', '')
    return features.normalize_for_analysis(preserved)


def prepare(documents, seeds, candidate_terms=(), exclusions=(), *, target_context=None):
    """Return normalized text, bounded relevance and a transparent alias receipt."""
    normalized = [normalize((document.title + '\n\n' if document.title and document.title not in document.text else '') + document.text)
                  for document in documents]
    seed_text = ' / '.join(seeds)
    grinder_scope = bool(COFFEE.search(seed_text) and re.search(r'grind|磨豆', seed_text, re.I))
    power_scope = bool(re.search(r'portable.*power|power.*station|便携.*电源', seed_text, re.I))
    cursor_scope = bool(re.search(r'\bcursor\b', seed_text, re.I))
    open_audio_scope = bool(re.search(r'open[ -]ear|开放式耳机|不入耳', seed_text, re.I))
    ring_scope = bool(re.search(r'(?<![a-z0-9])ring(?![a-z0-9])', seed_text, re.I)) and not RING_NOISE_RE.search(seed_text)
    exclusion_re = _compile_exclusion_re(exclusions)
    aliases = list(seeds)
    qualified_power_aliases = []
    if power_scope:
        # Reuse actual catalog model aliases as category witnesses. Brand-wide home
        # storage is still adjacent; a proposed brand alone does not prove portability.
        from .commercial import BRAND_CATALOG
        power_names = relevance.pattern([alias for info in BRAND_CATALOG.values() if info['domain'] == 'power' for alias in info['aliases']])
        portable_models = relevance.pattern([alias for info in BRAND_CATALOG.values() if info['domain'] == 'power'
                                              for alias in info['aliases'] if re.search(r'\d', alias)])
        for term in candidate_terms[:8]:
            if not power_names.search(term):
                continue
            match = relevance.pattern([term])
            if any(match.search(text) and portable_models.search(text) and not FIXED_STORAGE.search(text) for text in normalized):
                aliases.append(term)
                qualified_power_aliases.append(term)
    if grinder_scope:
        aliases += ['hand grinder', 'handgrinder', 'manual grinder', 'travel grinder', 'portable grinder']
        aliases += [f'{kind} coffee grinder' for kind in ('hand', 'manual', 'travel', 'portable')]
        # A model proposal needs actual category support in this input before it becomes
        # a core alias. A bare number or an embedding neighbor is insufficient.
        for term in candidate_terms[:8]:
            if not re.search(r'[a-z].*\d|\d.*[a-z]', term, re.I):
                continue
            match = relevance.pattern([term])
            if any(match.search(text) and HAND_GRINDER.search(text) and
                   COFFEE.search(text + ' ' + document.group) for text, document in zip(normalized, documents, strict=True)):
                aliases.append(term)
    admitted = relevance.classify_texts(normalized, aliases, additional_context=(target_context or {}).get("windowVersion") == 2)
    for index, (document, text, result) in enumerate(zip(documents, normalized, admitted, strict=True)):
        reason = None
        if open_audio_scope and result['focus'] and not re.search(
                r'\b(?:ear[ -]?buds?|buds?|earphones?|headphones?|headsets?|airpods?|open[ -]ear[ -](?:clips?|buds?|designs?)|bone.conduction|audio|music|shokz|openfit|openrun|aerofit|running|cycling|commut\w*|workouts?)\b|耳机|漏音|骨传导',
                text, re.I) and document.group.lower() not in {'headphones', 'headphoneadvice', 'earbuds', 'shokz', 'headsets'}:
            reason = 'unconfirmed_audio_context'
        if grinder_scope and result['focus']:
            coffee_context = COFFEE.search(text + ' ' + document.group)
            if not coffee_context:
                reason = 'unconfirmed_coffee_context'
            elif re.search(r'drawer|cupboard|organizer|storage|spare', result['focus'], re.I) and not re.search(
                    r'\b(?:grind(?:ing)?|burrs?|clicks?|adjust\w*|ergonom\w*|noisy|noise|quiet|silent)\b', result['focus'], re.I):
                reason = 'incidental_inventory'
            elif re.search(r'\brecipe\b', text, re.I) and not re.search(
                    r'\b(?:grind(?:ing)?|burrs?|adjust\w*|ergonom\w*|noisy|noise|quiet|silent)\b', result['focus'], re.I):
                remainder = relevance.pattern(aliases).sub('', result['focus'])
                if re.search(r'(?im)^\s*grinder\s*:', result['focus']) or not re.search(
                        r'\b(?!(?:clicks?|mk\d*|grinders?|settings?)\b)[a-z]{4,}\b', remainder, re.I):
                    reason = 'incidental_equipment'
            if not reason and re.search(r'for instance|for example|\be\.g\.', result['focus'], re.I) and not relevance.pattern(aliases).search(document.title):
                parts = [part for _, _, part in semantics.sentences(result['focus'])]
                if parts and all(re.search(r'for instance|for example|\be\.g\.', part, re.I) for part in parts):
                    reason = 'incidental_example'
        if power_scope and FIXED_STORAGE.search(text) and not PORTABLE_STATION.search(text):
            reason = 'adjacent_fixed_storage'
        elif power_scope and result['focus'] and qualified_power_aliases and not relevance.pattern(seeds).search(text) and not (
                PORTABLE_STATION.search(text) or portable_models.search(text)):
            reason = 'unconfirmed_power_model'
        if exclusion_re and result['focus'] and exclusion_re.search(text):
            reason = 'excluded_by_plan'
        if not reason and ring_scope and result['focus']:
            if RING_NOISE_RE.search(text) and not RING_PRODUCT_CTX_RE.search(text):
                reason = 'ring_offtopic_polysemy'
            elif document.group.lower() in {'eldenring', 'lotr', 'tolkienfans', 'engagementrings', 'jewelry', 'boxing', 'ufc', 'wrestling', 'philippines', 'tagalog'} and not RING_PRODUCT_CTX_RE.search(text):
                reason = 'ring_offtopic_community'
        other_anchors = [term for term in aliases if not re.search(r'\bcursor\b', term, re.I)] if cursor_scope else []
        if not reason and cursor_scope and not (other_anchors and relevance.pattern(other_anchors).search(text)):
            if document.group.lower() in CURSOR_NOISE_SUBS and not CURSOR_PRODUCT.search(text):
                reason = 'cursor_css_or_ui_community'
            else:
                valid = []
                for start, end, sentence in semantics.sentences(text):
                    if re.search(r'\bcursor\b', sentence, re.I) and (
                        CURSOR_PRODUCT.search(sentence) or not CURSOR_CARET.search(sentence)):
                        valid.append((start, end, sentence))
                if result['focus'] and not valid:
                    reason = 'cursor_caret_only'
                elif not result['focus'] and document.group.lower() in {'cursor', 'cursorai'} and re.search(
                        r'\b(?:billing|subscription|account|credits?|composer|tokens?|model)\b', text, re.I):
                    result.update(focus=text, method='trusted_product_community', focus_coordinates=[
                        {'focus': [0, len(text)], 'normalized': [0, len(text)]}])
                elif valid:
                    # Do not keep another IDE's caret sentence just because a separate
                    # paragraph also mentions Cursor as a product.
                    focus, coordinates, offset = [], [], 0
                    for start, end, sentence in valid:
                        focus.append(sentence)
                        coordinates.append({'focus': [offset, offset + len(sentence)], 'normalized': [start, end]})
                        offset += len(sentence) + 1
                    result.update(focus='\n'.join(focus), focus_coordinates=coordinates)
        if reason:
            result.update(focus='', method='context:' + reason, focus_coordinates=[])
        elif result['focus'] and result['method'] == 'bounded_phrase':
            result['method'] = 'bounded_product_context_v2'
        admitted[index] = result
    pairs = list(zip(normalized, admitted, strict=True))
    if target_context is not None:
        from .product_scope import refine
        pairs = refine(documents, pairs, seeds, target_context, exclusion_re)
    return pairs, tuple(dict.fromkeys(aliases))
