"""Verify English event hypotheses on the cited span, separately from retrieval."""

import re, os
from .consumer_retrieval import runtime, LOCK, device
import numpy as np

HYPOTHESES = {
    "returned": "I have already returned a product to the seller.",
    "refund": "I received a refund.",
    "exchange": "I sent the item back for a replacement.",
    "switch": "I changed to another product.",
    "paid": "I spent money.",
    "bought": "I bought something.",
    "need": "I am looking for something.",
    "helped": "The solution worked for me.",
    "failed": "I tried something that did not work.",
    "relapse": "The same problem happened again.",
    "workaround": "I had to take an extra step to deal with this.",
    "problem": "I experienced a problem with the product.",
    "intent": "I considered returning the product.",
    "requested": "I asked for a refund.",
}
OPPOSITE = {
    "returns": "I decided to keep the product.",
    "repair": "My problem is still unresolved.",
    "switch": "I stayed with the same brand.",
    "buy": "I decided not to buy this product.",
    "issues": "I have not had any problems.",
    "listing": "The product met my expectations.",
    "risk": "I could use the product without restrictions.",
    "opportunity": "The product already meets my needs.",
}
PRIMARY = {
    "returns": "returned",
    "repair": "helped",
    "buy": "bought",
    "price": "paid",
    "switch": "switch",
    "listing": "problem",
    "risk": "problem",
    "issues": "problem",
    "opportunity": "workaround",
}


def infer(pairs):
    if not pairs:
        return []
    with LOCK:
        model = runtime(os.environ.get("CONSUMER_E5_DIR", ""), "nli-")
        if not model:
            return []
        tok, session = model
        answer = []
        size = 32 if session.get_providers()[0] == "CUDAExecutionProvider" else 8
        for start in range(0, len(pairs), size):
            batch = tok.encode_batch(pairs[start : start + size])
            inp = {
                "input_ids": np.array([x.ids for x in batch], dtype=np.int64),
                "attention_mask": np.array([x.attention_mask for x in batch], dtype=np.int64),
                "token_type_ids": np.array([x.type_ids for x in batch], dtype=np.int64),
            }
            logits = session.run(None, {f.name: inp[f.name] for f in session.get_inputs()})[0]
            probs = np.exp(logits - logits.max(axis=1, keepdims=True))
            probs /= probs.sum(axis=1, keepdims=True)
            for contradiction, entailment, neutral in probs:
                answer.append(
                    "support"
                    if entailment >= 0.85
                    else "conflict" if contradiction >= 0.85 else "uncertain"
                )
        return answer


def verify(candidates, trace, task):
    if not trace:
        return
    pairs = []
    refs = []

    def queue(item, key, hypothesis):
        if not re.search("[a-zA-Z]{3}", item["quote"]) or re.search("[\u4e00-\u9fff]", item["quote"]):
            return
        pairs.append((item["quote"], hypothesis))
        refs.append((item, key))

    gpu = device("nli-") == "CUDAExecutionProvider"
    trace["inferenceDevice"] = "CUDA" if gpu else "CPU"
    for event in candidates[: 1024 if gpu else 64]:
        queue(event, "check", HYPOTHESES[event["kind"]])
    for passage in trace["matches"]:
        if task in PRIMARY:
            queue(passage, "check", HYPOTHESES[PRIMARY[task]])
        if task in OPPOSITE:
            queue(passage, "opposite", OPPOSITE[task])
    try:
        answers = infer(pairs)
    except (OSError, RuntimeError, ValueError, ImportError, MemoryError):
        trace["inference"] = "unavailable"
        return
    trace["inference"] = "deberta-v3-xsmall@e8b96a5" if answers else "not_run"
    trace["checked"] = len(answers)
    for (item, key), value in zip(refs, answers):
        item[key] = value


def reason_span(sentence, match):
    # Require an explicit directional connective on the correct side of the event.
    before = sentence[: match.start()].strip()
    after = sentence[match.end() :]
    rhs = re.search(r"(?:\bbecause(?: of)?\b|\bdue to\b|\bcuz\b|因为|由于)\s*(.+)", after, re.I)
    lhs = re.search(
        r"(.+?)(?:,\s*)?(?:\bso\b|\bwhich is why\b|\bas a result\b|所以|导致)\s*[,，]?\s*$", before, re.I
    )
    if not lhs and not rhs:
        return ""
    span = (rhs or lhs).group(1).strip(" ,，.。")
    if re.search(
        r"\b(?:maybe|perhaps|probably|might|if|someone|they returned)\b|可能|也许|如果", span, re.I
    ):
        return ""
    return span if 4 <= len(span) <= 220 else ""
