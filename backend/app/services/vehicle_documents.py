"""Private vehicle documents (licence, policy, receipts). Files live under users/{id}/private/vehicle-docs/, which
CloudFront refuses to serve; the owner opens them through a short-lived signed URL. They are never published,
so they are not scanned."""

from __future__ import annotations

import uuid
from pathlib import Path

from fastapi import HTTPException

import app.config as app_config
from app.logging_config import get_logger

logger = get_logger(__name__)

DOCUMENT_KINDS = ("license", "insurance", "receipt", "other")
DOCUMENT_TYPES = {
    "application/pdf": ".pdf",
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}
MAX_DOCUMENT_BYTES = 10 * 1024 * 1024
MAX_DOCUMENTS_PER_VEHICLE = 30
URL_TTL_SECONDS = 120
LOCAL_UPLOAD_PURPOSE = "vehicle-doc-upload"
LOCAL_READ_PURPOSE = "vehicle-doc-read"


def _uses_s3() -> bool:
    return app_config.settings.media_storage_provider == "s3" and bool(app_config.settings.s3_media_bucket)


def _s3():
    import boto3
    from botocore.config import Config

    region = app_config.settings.aws_region
    return boto3.client(
        "s3", region_name=region, endpoint_url=f"https://s3.{region}.amazonaws.com", config=Config(signature_version="s3v4")
    )


def document_key(user_id: uuid.UUID, document_id: uuid.UUID, content_type: str) -> str:
    return f"users/{user_id}/private/vehicle-docs/{document_id}{DOCUMENT_TYPES[content_type]}"


def _local_path(storage_key: str) -> Path:
    if ".." in storage_key or not storage_key.startswith("users/") or "/private/vehicle-docs/" not in storage_key:
        raise HTTPException(status_code=400, detail="Invalid document key")
    return Path(app_config.settings.private_upload_dir) / storage_key


def upload_target(document_id: uuid.UUID, storage_key: str, content_type: str) -> dict:
    """Where the browser PUTs the file: a presigned S3 URL, or locally an API route with a signed token."""
    if _uses_s3():
        url = _s3().generate_presigned_url(
            ClientMethod="put_object",
            Params={"Bucket": app_config.settings.s3_media_bucket, "Key": storage_key, "ContentType": content_type},
            ExpiresIn=600,
        )
        return {"upload_url": url, "headers": {"Content-Type": content_type}}
    from app.services.vehicle_secrets import sign

    token = sign(LOCAL_UPLOAD_PURPOSE, str(document_id), ttl_seconds=600)
    return {
        "upload_url": f"/api/v1/garage/documents/{document_id}/local-file?token={token}",
        "headers": {"Content-Type": content_type},
    }


def write_local(storage_key: str, data: bytes) -> None:
    path = _local_path(storage_key)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def read_local(storage_key: str) -> bytes:
    path = _local_path(storage_key)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="document_not_found")
    return path.read_bytes()


def stored_size(storage_key: str) -> int | None:
    """The uploaded object's size, or None if nothing was uploaded."""
    if _uses_s3():
        from botocore.exceptions import ClientError

        try:
            head = _s3().head_object(Bucket=app_config.settings.s3_media_bucket, Key=storage_key)
        except ClientError:
            return None
        return int(head.get("ContentLength") or 0)
    path = _local_path(storage_key)
    return path.stat().st_size if path.is_file() else None


def read_url(document_id: uuid.UUID, storage_key: str, filename: str, content_type: str) -> str:
    if _uses_s3():
        from urllib.parse import quote

        return _s3().generate_presigned_url(
            ClientMethod="get_object",
            Params={
                "Bucket": app_config.settings.s3_media_bucket,
                "Key": storage_key,
                "ResponseContentType": content_type,
                "ResponseContentDisposition": f"inline; filename*=UTF-8''{quote(filename)}",
            },
            ExpiresIn=URL_TTL_SECONDS,
        )
    from app.services.vehicle_secrets import sign

    token = sign(LOCAL_READ_PURPOSE, str(document_id), ttl_seconds=URL_TTL_SECONDS)
    return f"/api/v1/garage/documents/{document_id}/local-file?token={token}"


def delete_document_objects(keys: list[str]) -> None:
    for key in keys:
        try:
            if _uses_s3():
                _s3().delete_object(Bucket=app_config.settings.s3_media_bucket, Key=key)
            else:
                _local_path(key).unlink(missing_ok=True)
        except Exception:
            logger.exception("Could not delete vehicle document %s", key)
