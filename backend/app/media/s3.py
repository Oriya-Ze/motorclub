from uuid import UUID

from fastapi import HTTPException

import app.config as app_config
from app.media.base import MediaPurpose, MediaStorage, UploadRequest
from app.media.keys import generate_storage_key, private_storage_key
from app.media.validation import validate_upload_metadata


class S3MediaStorage(MediaStorage):
    def __init__(self) -> None:
        if not app_config.settings.s3_media_bucket:
            raise ValueError("S3_MEDIA_BUCKET is required when MEDIA_STORAGE_PROVIDER=s3")
        self._bucket = app_config.settings.s3_media_bucket
        region = app_config.settings.aws_region
        # boto3 loads here, not at import: most requests never touch S3, and a cold start should not pay for it.
        import boto3
        from botocore.config import Config

        self._client = boto3.client(
            "s3",
            region_name=region,
            endpoint_url=f"https://s3.{region}.amazonaws.com",
            config=Config(signature_version="s3v4"),
        )

    async def create_upload_request(
        self,
        *,
        user_id: UUID,
        purpose: MediaPurpose,
        content_type: str,
        size_bytes: int,
        original_filename: str | None,
    ) -> UploadRequest:
        media_type, extension = validate_upload_metadata(
            content_type=content_type,
            size_bytes=size_bytes,
            original_filename=original_filename,
        )
        normalized_type = content_type.split(";", 1)[0].strip().lower()
        # A video goes up to the private path, since a phone's file can say where it was filmed. Records keep the
        # public form of the key, which never exists itself: only the processed copies are public.
        storage_key = generate_storage_key(
            user_id=user_id,
            purpose=purpose,
            extension=extension,
            private=media_type == "image",
        )

        expires_in = app_config.settings.s3_presigned_url_expiry_seconds
        if media_type == "video":
            expires_in = max(expires_in, 1800)

        try:
            upload_url = self._client.generate_presigned_url(
                ClientMethod="put_object",
                Params={
                    "Bucket": self._bucket,
                    "Key": private_storage_key(storage_key),
                    "ContentType": normalized_type,
                },
                ExpiresIn=expires_in,
            )
        except Exception as exc:
            from botocore.exceptions import BotoCoreError, ClientError

            if not isinstance(exc, (BotoCoreError, ClientError)):
                raise
            raise HTTPException(status_code=503, detail="Unable to create upload URL") from exc

        return UploadRequest(
            storage_key=storage_key,
            media_type=media_type,
            purpose=purpose,
            upload_method="PUT",
            upload_url=upload_url,
            required_headers={"Content-Type": normalized_type},
            expires_in=expires_in,
        )

    def resolve_url(self, storage_key_or_legacy_path: str) -> str:
        if storage_key_or_legacy_path.startswith("http://") or storage_key_or_legacy_path.startswith("https://"):
            return storage_key_or_legacy_path
        if storage_key_or_legacy_path.startswith("/uploads/"):
            if app_config.settings.media_base_url:
                return f"{app_config.settings.media_base_url.rstrip('/')}{storage_key_or_legacy_path}"
            return storage_key_or_legacy_path
        if "/private/" in storage_key_or_legacy_path:
            raise ValueError("Private media is not served from the public CDN")
        if not app_config.settings.media_base_url:
            raise ValueError("MEDIA_BASE_URL is required to resolve S3 storage keys")
        return f"{app_config.settings.media_base_url.rstrip('/')}/{storage_key_or_legacy_path.lstrip('/')}"
