"""@username mentions in comments.

Usernames start with a Latin letter and hold letters, digits, dots and underscores (app.auth.validation),
so a mention is @ followed by that shape. A dot or underscore at the end is punctuation, not part of the name.
"""

import re

MENTION_RE = re.compile(r"(?<![\w@])@([A-Za-z][A-Za-z0-9_.]{2,29})")
MAX_MENTIONS = 10


def extract_mentions(text: str | None) -> list[str]:
    """Lower-cased usernames mentioned in text, in order, without repeats; at most MAX_MENTIONS."""
    found: list[str] = []
    for match in MENTION_RE.finditer(text or ""):
        name = match.group(1).rstrip("._").lower()
        if len(name) >= 3 and name not in found:
            found.append(name)
        if len(found) >= MAX_MENTIONS:
            break
    return found
