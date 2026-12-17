"""Settings › security checks the current password before the new-password fields open."""
import uuid
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.auth.cognito import CognitoAuthProvider


class FakeDb:
    def __init__(self, user):
        self.user = user

    async def get(self, _model, _id):
        return self.user


@pytest.mark.asyncio
async def test_a_right_password_passes_and_its_sign_in_is_revoked(monkeypatch):
    provider = CognitoAuthProvider(FakeDb(SimpleNamespace(email="member@example.com")))
    seen, revoked = [], []
    monkeypatch.setattr(provider, "_initiate_password_auth", lambda email, pw: seen.append((email, pw)) or {"RefreshToken": "r1"})

    async def revoke(token):
        revoked.append(token)

    monkeypatch.setattr(provider, "revoke_refresh_token", revoke)
    await provider.verify_password(uuid.uuid4(), "Right-pass-1")
    assert seen == [("member@example.com", "Right-pass-1")]
    assert revoked == ["r1"]


@pytest.mark.asyncio
async def test_a_wrong_password_is_reported_as_incorrect(monkeypatch):
    provider = CognitoAuthProvider(FakeDb(SimpleNamespace(email="member@example.com")))

    def refuse(_email, _pw):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    monkeypatch.setattr(provider, "_initiate_password_auth", refuse)
    with pytest.raises(HTTPException) as exc:
        await provider.verify_password(uuid.uuid4(), "wrong")
    assert exc.value.status_code == 400
    assert exc.value.detail == "Current password is incorrect"
