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


REQUESTS = [(key, re.compile(rx, re.I)) for key, rx in RULES["requests"].items()]
STAGES = [(key, re.compile(rx, re.I)) for key, rx in RULES["stages"].items()]
EXCLUDE = re.compile(RULES["stageExclusion"], re.I)
UNRELATED_CHARGE = re.compile(RULES["unrelatedCharge"], re.I)


def purchase_signals(text):
    for start, sentence, left, clause in _clauses(text):
        if EXCLUDE.search(clause):
            continue
        for field, patterns in (("state", REQUESTS), ("stage", STAGES)):
            for name, rx in patterns:
                if field == "stage" and name != "budget" and ("?" in sentence or "？" in sentence):
                    continue
                if name == "purchased" and UNRELATED_CHARGE.search(clause):
                    continue
                match = rx.search(clause)
                if match:
                    a, b = start + left + match.start(), start + left + match.end()
                    yield {"start": a, "end": b, "raw": text[a:b], "sentence": sentence, field: name,
                           "rule_id": name, "method": "purchase_signal_v4", "coordinate_space": "focus"}


def _clauses(text):
    for start, _, sentence in sentences(text):
        normalized = sentence.replace("’", "'").replace("‘", "'")
        offsets = [(0, 0), *(m.span() for m in BOUNDARIES.finditer(normalized)), (len(sentence), len(sentence))]
        for (_, left), (right, _) in zip(offsets, offsets[1:]):
            clause = normalized[left:right]
            if clause.strip():
                yield start, sentence, left, clause


def product_issues(text):
    for start, sentence, left, clause in _clauses(text):
        if SKIP_SENTENCE.search(sentence) or SKIP_CLAUSE.search(clause):
            continue
        for label, rx in THEMES:
            match = rx.search(clause)
            if not match:
                continue
            a, b = start + left + match.start(), start + left + match.end()
            yield {"start": a, "end": b, "raw": text[a:b], "sentence": sentence, "label": label,
                   "method": "product_issue_rules", "coordinate_space": "focus"}
