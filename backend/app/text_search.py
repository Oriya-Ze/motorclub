"""Helpers for the ILIKE searches."""


def escape_like(text: str) -> str:
    """The text as typed: a % or _ in a search is a character to find, not a wildcard that matches everyone."""
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
