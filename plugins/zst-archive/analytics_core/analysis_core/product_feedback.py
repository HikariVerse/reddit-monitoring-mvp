"""Source spans for version 4 product-issue rules shared with quick analysis."""
import json
from pathlib import Path
import re

from research.semantics import sentences

RULES = json.loads(Path(__file__).with_name("product-feedback-v4.json").read_text(encoding="utf-8"))
BOUNDARIES = re.compile(RULES["boundaries"], re.I)
SKIP_SENTENCE = re.compile(RULES["skipSentence"], re.I)
SKIP_CLAUSE = re.compile(RULES["skipClause"], re.I)
THEMES = [(label, re.compile(pattern, re.I)) for label, pattern in RULES["themes"].items()]


def product_issues(text):
    for start, _, sentence in sentences(text):
        normalized = sentence.replace("’", "'").replace("‘", "'")
        if SKIP_SENTENCE.search(normalized):
            continue
        offsets = [(0, 0), *(m.span() for m in BOUNDARIES.finditer(normalized)), (len(sentence), len(sentence))]
        for (_, left), (right, _) in zip(offsets, offsets[1:]):
            clause = normalized[left:right]
            if not clause.strip() or SKIP_CLAUSE.search(clause):
                continue
            for label, rx in THEMES:
                match = rx.search(clause)
                if not match:
                    continue
                a, b = start + left + match.start(), start + left + match.end()
                yield {"start": a, "end": b, "raw": text[a:b], "sentence": sentence, "label": label,
                       "method": "product_issue_rules", "coordinate_space": "focus"}
