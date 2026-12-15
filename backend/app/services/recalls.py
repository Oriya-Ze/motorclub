"""Open recalls by licence plate, from the Ministry of Transport list of vehicles that have not had a recall done
(data.gov.il, "כלי רכב שלא ביצעו ריקול"). When the fix is done the vehicle drops off the list."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date

import httpx

from app.services.vehicle_catalog import DATASTORE_URL

RECALL_RESOURCE_ID = "36bf1404-0be4-49d2-82dc-2f1ead4a8b93"
TIMEOUT_SECONDS = 10.0


class RecallLookupUnavailable(Exception):
    """data.gov.il did not answer; the last known state stays as it is."""


@dataclass(frozen=True)
class OpenRecall:
    recall_id: int
    recall_type: str | None
    category: str | None
    description: str | None
    opened_on: date | None


def _text(value) -> str | None:
    text = " ".join(str(value or "").split())
    return text or None


def _date(value) -> date | None:
    try:
        return date.fromisoformat(str(value or "")[:10])
    except ValueError:
        return None


async def open_recalls(plate: str) -> list[OpenRecall]:
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS) as client:
            response = await client.get(
                DATASTORE_URL,
                params={
                    "resource_id": RECALL_RESOURCE_ID,
                    "filters": json.dumps({"MISPAR_RECHEV": int(plate)}),
                    "limit": 50,
                },
            )
            response.raise_for_status()
            records = response.json().get("result", {}).get("records", [])
    except (httpx.HTTPError, ValueError) as exc:
        raise RecallLookupUnavailable from exc
    found: dict[int, OpenRecall] = {}
    for row in records:
        try:
            recall_id = int(row.get("RECALL_ID"))
        except (TypeError, ValueError):
            continue
        found[recall_id] = OpenRecall(
            recall_id=recall_id,
            recall_type=_text(row.get("SUG_RECALL")),
            category=_text(row.get("SUG_TAKALA")),
            description=_text(row.get("TEUR_TAKALA")),
            opened_on=_date(row.get("TAARICH_PTICHA")),
        )
    return list(found.values())
