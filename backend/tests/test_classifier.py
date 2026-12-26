from decimal import Decimal

import pytest

from assets_and_funds.adapters.base import MovementRead
from assets_and_funds.services.classifier import classified, classify


@pytest.mark.parametrize(
    ("concept", "counterparty", "kind"),
    [
        ("Compra con tarjeta en MERCADONA", None, "card"),
        ("TRANSFERENCIA A FAVOR DE ANA", None, "transfer"),
        ("Bizum recibido", None, "transfer"),
        ("Liquidación de intereses", None, "interest"),
        ("Dividendo ACME", None, "dividend"),
        ("Comisión de mantenimiento", None, "fee"),
        ("Retención IRPF intereses", None, "tax"),  # the tax wins over the interest
        ("Pago", "Agencia Tributaria", "tax"),
        ("COMISIÓN", None, "fee"),  # accents do not matter
        ("Recibo gimnasio", None, "other"),
    ],
)
def test_the_concept_gives_the_kind(concept: str, counterparty: str | None, kind: str) -> None:
    assert classify(concept, counterparty) == kind


def test_a_kind_the_adapter_set_is_kept() -> None:
    from datetime import date
    from decimal import Decimal

    def read(kind: str, concept: str) -> MovementRead:
        return MovementRead(
            "a", concept, date(2026, 12, 1), None, Decimal(-1), "EUR", concept, None,
            kind, "booked",  # type: ignore[arg-type]
        )  # fmt: skip

    kept, guessed = classified([read("fee", "Compra tarjeta"), read("other", "Compra tarjeta")])
    assert (kept.kind, guessed.kind) == ("fee", "card")


@pytest.mark.parametrize(
    ("concept", "amount", "kind"),
    [
        ("Comisión de mantenimiento", Decimal("-12"), "fee"),  # an outgoing fee is a fee
        ("Comisión de mantenimiento", Decimal("300"), "other"),  # an incoming one is not
        ("Comisión transferencia recibida", Decimal("150"), "transfer"),  # falls to the next rule
    ],
)
def test_only_an_outgoing_amount_is_a_fee(concept: str, amount: Decimal, kind: str) -> None:
    assert classify(concept, None, amount) == kind
