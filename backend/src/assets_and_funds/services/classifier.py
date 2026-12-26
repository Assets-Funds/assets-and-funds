"""Guess the kind of a cash movement from its concept; banks over PSD2 give no category."""

import unicodedata
from dataclasses import replace
from decimal import Decimal
from typing import Literal, get_args

from assets_and_funds.adapters.base import MovementRead

Kind = Literal["transfer", "card", "interest", "dividend", "fee", "tax", "other"]
KINDS: tuple[str, ...] = get_args(Kind)

# The first rule that matches wins, so the narrow ones (a tax on interest) come before the wide.
# shortcut: Spanish keywords checked against the app, not against a real bank's own wording;
# extend the lists as real concepts show up under "other".
_RULES: tuple[tuple[Kind, tuple[str, ...]], ...] = (
    ("tax", ("retencion", "irpf", "hacienda", "agencia tributaria", "aeat", "impuesto")),
    ("fee", ("comision", "mantenimiento", "cuota", "gastos")),
    ("dividend", ("dividendo",)),
    ("interest", ("interes", "remuneracion", "liquidacion cuenta")),
    ("card", ("tarjeta", "tarj.", "tpv", "visa", "mastercard", "pago movil")),
    ("transfer", ("transferencia", "transf.", "traspaso", "bizum", "ingreso", "reintegro")),
)


def plain_text(text: str) -> str:
    """Return the text in lower case and without accents, ready to match words."""
    decomposed = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in decomposed if not unicodedata.combining(c))


def classify(concept: str, counterparty: str | None = None, amount: Decimal | None = None) -> Kind:
    """Return the kind a concept points at, or ``other`` when no rule matches.

    A fee only takes money out: an incoming amount with a fee-like concept falls to the next rule.
    """
    text = plain_text(f"{concept} {counterparty or ''}")
    incoming = amount is not None and amount > 0
    return next(
        (
            kind
            for kind, words in _RULES
            if not (incoming and kind == "fee") and any(w in text for w in words)
        ),
        "other",
    )


def classified(movements: list[MovementRead]) -> list[MovementRead]:
    """Give a kind to the movements the adapter left as ``other``; a kind it set stays."""
    return [
        replace(m, kind=classify(m.concept, m.counterparty, m.amount)) if m.kind == "other" else m
        for m in movements
    ]
