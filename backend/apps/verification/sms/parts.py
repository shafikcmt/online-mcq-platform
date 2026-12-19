"""How many SMS parts a message is billed as (BulkSMSBD's rule).

- English / GSM 03.38 text: 160 characters in one part, 153 per part when it is split.
- Bangla / any other Unicode text: 70 characters in one part, 67 per part when it is split.

One unusual character (a Bangla letter, an emoji, a curly quote) makes the whole message Unicode.
GSM *extension* characters (``^ { } \\ [ ~ ] | €`` and form feed) take two characters each.
Unicode length is counted in UTF-16 code units, which is what the gateways bill (an emoji is two).
"""

import math
from dataclasses import dataclass

GSM = "gsm"
UNICODE = "unicode"

_GSM_BASIC = frozenset(
    "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡"
    "ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"
)
_GSM_EXTENSION = frozenset("^{}\\[~]|€\f")

LIMITS = {GSM: (160, 153), UNICODE: (70, 67)}  # (one part, per part when split)


@dataclass(frozen=True)
class SmsParts:
    encoding: str  # "gsm" or "unicode"
    length: int  # characters as the gateway counts them
    parts: int  # billed parts (0 for an empty message)


def count_sms_parts(message: str) -> SmsParts:
    if not message:
        return SmsParts(GSM, 0, 0)
    if all(ch in _GSM_BASIC or ch in _GSM_EXTENSION for ch in message):
        encoding = GSM
        length = sum(2 if ch in _GSM_EXTENSION else 1 for ch in message)
    else:
        encoding = UNICODE
        length = len(message.encode("utf-16-le")) // 2
    single, per_part = LIMITS[encoding]
    parts = 1 if length <= single else math.ceil(length / per_part)
    return SmsParts(encoding, length, parts)
