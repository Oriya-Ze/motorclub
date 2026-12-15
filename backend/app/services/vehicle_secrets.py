"""The vehicle passport's secret: encrypts stored licence plates and signs links that work without signing in.

One random key (32 bytes, base64) lives in Secrets Manager. Two keys are derived from it, one per use, so a signed
link can never be turned into a plate or the reverse. If the key were lost the stored plates could not be read;
owners would be asked to type the plate again, and nothing else breaks.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time

import app.config as app_config

_LOCAL_DEV_KEY = base64.b64encode(b"motorclub-local-vehicle-data-key!").decode()
_master_cache: bytes | None = None


class VehicleKeyUnavailable(RuntimeError):
    """The key is not configured; plates cannot be stored or read."""


def _master_key() -> bytes:
    global _master_cache
    if _master_cache:
        return _master_cache
    settings = app_config.settings
    raw = settings.vehicle_data_key
    if not raw and settings.vehicle_data_key_secret_arn:
        import boto3

        secret = boto3.client("secretsmanager", region_name=settings.aws_region).get_secret_value(
            SecretId=settings.vehicle_data_key_secret_arn
        )["SecretString"]
        try:
            parsed = json.loads(secret)
            raw = parsed.get("key", "") if isinstance(parsed, dict) else str(parsed)
        except json.JSONDecodeError:
            raw = secret.strip()
    if not raw and settings.is_local:
        raw = _LOCAL_DEV_KEY
    if not raw:
        raise VehicleKeyUnavailable("vehicle data key is not configured")
    key = base64.b64decode(raw)
    if len(key) < 32:
        raise VehicleKeyUnavailable("vehicle data key must be at least 32 bytes")
    _master_cache = key
    return key


def _derived(label: str) -> bytes:
    return hmac.new(_master_key(), label.encode(), hashlib.sha256).digest()


def encrypt_plate(plate: str) -> str:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    nonce = os.urandom(12)
    sealed = AESGCM(_derived("plate-v1")).encrypt(nonce, plate.encode(), b"plate")
    return "v1:" + base64.urlsafe_b64encode(nonce + sealed).decode()


def decrypt_plate(token: str | None) -> str | None:
    """None when there is no plate or it cannot be read (for example, encrypted under a different key)."""
    if not token or not token.startswith("v1:"):
        return None
    from cryptography.exceptions import InvalidTag
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    try:
        blob = base64.urlsafe_b64decode(token[3:])
        return AESGCM(_derived("plate-v1")).decrypt(blob[:12], blob[12:], b"plate").decode()
    except (InvalidTag, ValueError):
        return None


def sign(purpose: str, value: str, *, ttl_seconds: int | None = None) -> str:
    """A token that proves the server issued `value` for `purpose`: "<value>.<expiry>.<signature>"."""
    expires = str(int(time.time()) + ttl_seconds) if ttl_seconds else "0"
    mac = hmac.new(_derived("sign-v1"), f"{purpose}|{value}|{expires}".encode(), hashlib.sha256).digest()
    return f"{value}.{expires}.{base64.urlsafe_b64encode(mac[:18]).decode()}"


def verify(purpose: str, token: str) -> str | None:
    """The signed value, or None if the token is forged, for another purpose, or expired."""
    try:
        value, expires, signature = token.rsplit(".", 2)
    except ValueError:
        return None
    mac = hmac.new(_derived("sign-v1"), f"{purpose}|{value}|{expires}".encode(), hashlib.sha256).digest()
    if not hmac.compare_digest(base64.urlsafe_b64encode(mac[:18]).decode(), signature):
        return None
    if expires != "0" and (not expires.isdigit() or int(expires) < time.time()):
        return None
    return value
