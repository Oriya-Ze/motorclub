"""Phone numbers members publish for others to call."""

import re

from fastapi import HTTPException


def is_dialable_phone(value: str) -> bool:
    """7 to 15 digits, and not one digit repeated: 0000000000 is a placeholder nobody can call."""
    digits = re.sub(r"\D", "", value)
    return 7 <= len(digits) <= 15 and len(set(digits)) > 1


def require_dialable_phone(value: str) -> None:
    if not is_dialable_phone(value):
        raise HTTPException(status_code=400, detail="business_phone_invalid")
