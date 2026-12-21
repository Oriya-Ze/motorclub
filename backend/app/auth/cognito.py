import json
import re
import uuid

import httpx
from fastapi import HTTPException
from jose import JWTError, jwt
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.base import AuthProvider, AuthTokens, AuthUser
from app.config import settings
from app.logging_config import get_logger
from app.auth.validation import (
    validate_email_format,
    validate_full_name,
    validate_password_for_login,
    validate_password_for_registration,
    validate_username,
)
from app.models import ProfileSettings, SignInLink, User
from app.services.auth_lookup import resolve_login_email
from app.services.pending_password_reset import (
    cleanup_expired_password_resets,
    create_or_refresh_password_reset,
    delete_password_reset,
    verify_password_reset_code,
)
from app.services.pending_signup import (
    cleanup_expired_pending_signups,
    create_or_refresh_pending_signup,
    delete_pending_signup,
    resend_pending_signup_code,
    verify_pending_signup,
)

_jwks_cache: dict | None = None


logger = get_logger(__name__)

_SUB = re.compile(r"^[0-9a-fA-F-]{36}$")


def _federated_identity(claims: dict) -> tuple[str, str] | None:
    """(provider, user id at the provider) for a Google or Apple sign-in; None for an email-and-password sign-in."""
    identities = claims.get("identities")
    if isinstance(identities, str):
        try:
            identities = json.loads(identities)
        except ValueError:
            return None
    if not identities or not isinstance(identities, list) or not isinstance(identities[0], dict):
        return None
    provider, user_id = identities[0].get("providerName"), identities[0].get("userId")
    return (str(provider), str(user_id)) if provider and user_id else None


class GoogleSignupRequired(Exception):
    """A first Google or Apple sign-in with a new email. No member is created yet: the person chooses a username and accepts
    the terms first (POST /auth/google/complete), and only then the account exists."""

    def __init__(self, *, tokens: AuthTokens, id_token: str, suggested_username: str, full_name: str):
        super().__init__("google_signup_required")
        self.tokens = tokens
        self.id_token = id_token
        self.suggested_username = suggested_username
        self.full_name = full_name


def _suggest_username(raw: str) -> str:
    """A valid username close to the email's local part, or empty when nothing sensible is left."""
    cleaned = re.sub(r"[^a-z0-9._]", "_", (raw or "").lower())
    cleaned = re.sub(r"[._]{2,}", "_", cleaned).strip("._")
    cleaned = re.sub(r"^[^a-z]+", "", cleaned)[:30].rstrip("._")
    try:
        return validate_username(cleaned)
    except HTTPException:
        return ""


def _provider_full_name(claims: dict) -> str:
    """The person's name as the provider gave it, or empty."""
    name = claims.get("name") or f"{claims.get('given_name') or ''} {claims.get('family_name') or ''}"
    return " ".join(str(name).split())[:255]


def _is_relay_email(email: str) -> bool:
    """Apple's "Hide My Email": a random address that forwards to the person."""
    return email.strip().lower().endswith("@privaterelay.appleid.com")


def _claim_true(value) -> bool:
    return value is True or str(value).lower() == "true"


def _is_uuid_like(value: str) -> bool:
    try:
        uuid.UUID(value)
        return True
    except (ValueError, AttributeError, TypeError):
        return False


def _username_from_access_token(token: str | None) -> str | None:
    if not token:
        return None
    try:
        claims = jwt.get_unverified_claims(token)
    except JWTError:
        return None
    username = (claims.get("username") or claims.get("email") or "").strip()
    return username or None


def _needs_better_username(username: str | None, cognito_sub: str | None) -> bool:
    cleaned = (username or "").strip()
    if not cleaned:
        return True
    if cognito_sub and cleaned == cognito_sub:
        return True
    return _is_uuid_like(cleaned)


def _needs_better_full_name(full_name: str | None, username: str | None, cognito_sub: str | None) -> bool:
    cleaned = (full_name or "").strip()
    if not cleaned:
        return True
    if cognito_sub and cleaned == cognito_sub:
        return True
    if username and cleaned == username and _is_uuid_like(username):
        return True
    return False


def _resolve_username_from_claims(payload: dict, email: str) -> str:
    preferred = (payload.get("preferred_username") or "").strip()
    if preferred:
        return preferred

    claim_username = (payload.get("username") or "").strip()
    if claim_username and "@" in claim_username:
        return claim_username.split("@", 1)[0]
    if claim_username and not _is_uuid_like(claim_username):
        return claim_username

    if email and "@" in email:
        return email.split("@", 1)[0]
    return claim_username or "user"


# Cognito answers that say "try again", as opposed to a verdict on the session itself.
_TRANSIENT_COGNITO_ERRORS = frozenset(
    {
        "InternalErrorException",
        "InternalFailure",
        "LimitExceededException",
        "RequestTimeout",
        "ServiceUnavailable",
        "ServiceUnavailableException",
        "ThrottlingException",
        "TooManyRequestsException",
    }
)


def _aws_error_code(exc: Exception) -> str | None:
    """The code AWS answered with, or None when there was no answer (timeout, no connection)."""
    response = getattr(exc, "response", None)
    if not isinstance(response, dict):
        return None
    return (response.get("Error") or {}).get("Code")


class CognitoAuthProvider(AuthProvider):
    """AWS Cognito auth provider — activate with AUTH_PROVIDER=cognito."""

    def __init__(self, db: AsyncSession):
        self.db = db

    @property
    def jwks_url(self) -> str:
        return (
            f"https://cognito-idp.{settings.aws_region}.amazonaws.com/"
            f"{settings.cognito_user_pool_id}/.well-known/jwks.json"
        )

    @property
    def issuer(self) -> str:
        return f"https://cognito-idp.{settings.aws_region}.amazonaws.com/{settings.cognito_user_pool_id}"

    def _cognito_client(self):
        try:
            import boto3
        except ImportError as exc:
            raise HTTPException(status_code=500, detail="boto3 not installed") from exc
        return boto3.client("cognito-idp", region_name=settings.aws_region)

    async def _get_jwks(self) -> dict:
        global _jwks_cache
        if _jwks_cache is None:
            from app.jwks_prefetch import prefetched

            _jwks_cache = prefetched()
        if _jwks_cache is None:
            async with httpx.AsyncClient() as client:
                response = await client.get(self.jwks_url)
                response.raise_for_status()
                _jwks_cache = response.json()
        return _jwks_cache

    async def _decode_token(self, token: str, *, expected_use: str, access_token: str | None = None) -> dict:
        try:
            jwks = await self._get_jwks()
            unverified = jwt.get_unverified_header(token)
            key = next(k for k in jwks["keys"] if k["kid"] == unverified["kid"])
            payload = jwt.decode(
                token,
                key,
                algorithms=["RS256"],
                issuer=self.issuer,
                options={"verify_aud": False},
                # An ID token from the hosted sign-in (Google) carries at_hash, checked against its access token.
                access_token=access_token,
            )
            if payload.get("token_use") != expected_use:
                raise HTTPException(status_code=401, detail="Invalid Cognito token type")

            if expected_use == "access":
                if payload.get("client_id") != settings.cognito_client_id:
                    raise HTTPException(status_code=401, detail="Invalid Cognito client")
            elif payload.get("aud") != settings.cognito_client_id:
                raise HTTPException(status_code=401, detail="Invalid Cognito client")

            return payload
        except (JWTError, StopIteration, KeyError) as exc:
            raise HTTPException(status_code=401, detail="Invalid Cognito token") from exc

    async def _decode_access_token(self, token: str) -> dict:
        return await self._decode_token(token, expected_use="access")

    async def _decode_id_token(self, token: str, access_token: str | None = None) -> dict:
        return await self._decode_token(token, expected_use="id", access_token=access_token)

    def _fetch_cognito_user_attributes(self, login_email: str) -> dict[str, str]:
        client = self._cognito_client()
        response = client.admin_get_user(
            UserPoolId=settings.cognito_user_pool_id,
            Username=login_email,
        )
        return {attr["Name"]: attr["Value"] for attr in response.get("UserAttributes", [])}

    def _profile_from_claims(self, payload: dict, login_email: str, attrs: dict[str, str] | None = None) -> tuple[str, str, str]:
        attrs = attrs or {}
        email = (payload.get("email") or attrs.get("email") or login_email).strip()
        username = _resolve_username_from_claims(
            {
                "preferred_username": payload.get("preferred_username") or attrs.get("preferred_username"),
                "username": payload.get("username") or attrs.get("username"),
            },
            email,
        )
        full_name = (payload.get("name") or attrs.get("name") or "").strip() or username
        return email, username[:50], full_name[:255]

    async def _ensure_unique_username(self, username: str, exclude_user_id: uuid.UUID | None = None) -> str:
        candidate = username[:50]
        base = candidate
        suffix = 1
        while True:
            query = select(User).where(User.username == candidate)
            if exclude_user_id:
                query = query.where(User.id != exclude_user_id)
            existing = await self.db.scalar(query)
            if not existing:
                return candidate
            candidate = f"{base[:45]}_{suffix}"
            suffix += 1

    async def _apply_profile_updates(
        self,
        user: User,
        email: str,
        username: str,
        full_name: str,
    ) -> User:
        updated = False

        if email and "@" in email and (not user.email or "@" not in user.email):
            user.email = email
            updated = True

        if _needs_better_username(user.username, user.cognito_sub) and username:
            unique_username = await self._ensure_unique_username(username, user.id)
            if user.username != unique_username:
                user.username = unique_username
                updated = True

        if _needs_better_full_name(user.full_name, user.username, user.cognito_sub) and full_name:
            user.full_name = full_name
            updated = True

        if updated:
            await self.db.commit()
            await self.db.refresh(user)
        return user

    async def _member_by_sub(self, cognito_sub: str) -> User | None:
        """The member a Cognito sign-in belongs to: their own, or one they connected to their account."""
        user = await self.db.scalar(select(User).where(User.cognito_sub == cognito_sub))
        if user:
            return user
        return await self.db.scalar(
            select(User).join(SignInLink, SignInLink.user_id == User.id).where(SignInLink.cognito_sub == cognito_sub)
        )

    async def _get_or_create_user(
        self,
        cognito_sub: str,
        email: str,
        username: str,
        full_name: str,
        *,
        setup_pending: bool = False,
    ) -> User:
        user = await self._member_by_sub(cognito_sub)
        if user:
            return await self._apply_profile_updates(user, email, username, full_name)

        result = await self.db.execute(select(User).where(User.email == email))
        user = result.scalar_one_or_none()
        if user:
            user.cognito_sub = cognito_sub
            await self.db.commit()
            return await self._apply_profile_updates(user, email, username, full_name)

        unique_username = await self._ensure_unique_username(username)
        user = User(
            cognito_sub=cognito_sub,
            email=email,
            username=unique_username,
            full_name=full_name,
            account_setup_pending=setup_pending,
        )
        self.db.add(user)
        await self.db.flush()
        self.db.add(ProfileSettings(user_id=user.id))
        await self.db.commit()
        await self.db.refresh(user)
        return user

    def _to_auth_user(self, user: User) -> AuthUser:
        return AuthUser(
            id=user.id,
            email=user.email,
            username=user.username,
            full_name=user.full_name,
            cognito_sub=user.cognito_sub,
        )

    async def register(self, email: str, username: str, full_name: str, password: str) -> None:
        email = validate_email_format(email)
        username = validate_username(username)
        full_name = validate_full_name(full_name)
        validate_password_for_registration(password, email, username)

        # Clear expired sign-ups first, then let the pending sign-up check availability itself: it excludes the
        # member's own pending sign-up, so signing up again with the same email sends a fresh code instead of
        # failing with "Email already registered".
        await cleanup_expired_pending_signups(self.db)
        await create_or_refresh_pending_signup(
            self.db,
            email=email,
            username=username,
            full_name=full_name,
            password=password,
        )

    async def resend_confirmation(self, email: str) -> None:
        await resend_pending_signup_code(self.db, email)

    def _cognito_user_exists_sync(self, email: str) -> bool:
        client = self._cognito_client()
        try:
            client.admin_get_user(
                UserPoolId=settings.cognito_user_pool_id,
                Username=email,
            )
        except client.exceptions.UserNotFoundException:
            return False
        return True

    async def delete_identity(self, email: str, cognito_subs: list[str] | None = None) -> None:
        """Delete the password account and any Google or Apple sign-in of the member (a linked one goes with the account)."""
        self._delete_cognito_user(email)
        client = self._cognito_client()
        for cognito_sub in cognito_subs or []:
            if not _SUB.match(cognito_sub):
                continue
            found = client.list_users(UserPoolId=settings.cognito_user_pool_id, Filter=f'sub = "{cognito_sub}"', Limit=5)
            for cognito_user in found.get("Users", []):
                try:
                    client.admin_delete_user(UserPoolId=settings.cognito_user_pool_id, Username=cognito_user["Username"])
                except client.exceptions.UserNotFoundException:
                    continue

    def _delete_cognito_user(self, email: str) -> None:
        client = self._cognito_client()
        try:
            client.admin_delete_user(
                UserPoolId=settings.cognito_user_pool_id,
                Username=email,
            )
        except client.exceptions.UserNotFoundException:
            return

    def _remove_unconfirmed_cognito_user(self, email: str) -> None:
        client = self._cognito_client()
        try:
            response = client.admin_get_user(
                UserPoolId=settings.cognito_user_pool_id,
                Username=email,
            )
        except client.exceptions.UserNotFoundException:
            return

        if response.get("UserStatus") == "CONFIRMED":
            raise HTTPException(status_code=409, detail="Email already registered")

        client.admin_delete_user(
            UserPoolId=settings.cognito_user_pool_id,
            Username=email,
        )

    def _create_confirmed_cognito_user(
        self,
        email: str,
        username: str,
        full_name: str,
        password: str,
    ) -> None:
        client = self._cognito_client()
        self._remove_unconfirmed_cognito_user(email)

        try:
            client.admin_create_user(
                UserPoolId=settings.cognito_user_pool_id,
                Username=email,
                UserAttributes=[
                    {"Name": "email", "Value": email},
                    {"Name": "email_verified", "Value": "true"},
                    {"Name": "name", "Value": full_name},
                    {"Name": "preferred_username", "Value": username},
                ],
                MessageAction="SUPPRESS",
            )
        except client.exceptions.UsernameExistsException:
            if self._cognito_user_is_confirmed_sync(email):
                raise HTTPException(status_code=409, detail="Email already registered") from None
            self._remove_unconfirmed_cognito_user(email)
            client.admin_create_user(
                UserPoolId=settings.cognito_user_pool_id,
                Username=email,
                UserAttributes=[
                    {"Name": "email", "Value": email},
                    {"Name": "email_verified", "Value": "true"},
                    {"Name": "name", "Value": full_name},
                    {"Name": "preferred_username", "Value": username},
                ],
                MessageAction="SUPPRESS",
            )

        try:
            client.admin_set_user_password(
                UserPoolId=settings.cognito_user_pool_id,
                Username=email,
                Password=password,
                Permanent=True,
            )
        except client.exceptions.InvalidPasswordException as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    def _cognito_user_is_confirmed_sync(self, email: str) -> bool:
        client = self._cognito_client()
        try:
            response = client.admin_get_user(
                UserPoolId=settings.cognito_user_pool_id,
                Username=email,
            )
        except client.exceptions.UserNotFoundException:
            return False
        return response.get("UserStatus") == "CONFIRMED"

    async def confirm_sign_up(self, email: str, code: str, password: str) -> tuple[AuthUser, AuthTokens]:
        pending = await verify_pending_signup(
            self.db,
            email=email,
            code=code,
            password=password,
        )

        # Cognito is created only after the verification code is valid.
        # If later steps fail, roll back so the email is not left in Cognito.
        created_cognito = False
        try:
            if self._cognito_user_exists_sync(pending.email):
                self._delete_cognito_user(pending.email)

            self._create_confirmed_cognito_user(
                pending.email,
                pending.username,
                pending.full_name,
                password,
            )
            created_cognito = True

            auth_result = self._initiate_password_auth(pending.email, password)
            auth_user, tokens = await self._complete_auth_from_tokens(
                auth_result,
                fallback_email=pending.email,
            )
        except HTTPException:
            if created_cognito:
                self._delete_cognito_user(pending.email)
            raise
        except Exception as exc:
            if created_cognito:
                self._delete_cognito_user(pending.email)
            raise HTTPException(status_code=503, detail="Could not create account") from exc

        await delete_pending_signup(self.db, pending)
        return auth_user, tokens

    def _initiate_password_auth(self, email: str, password: str) -> dict:
        client = self._cognito_client()
        try:
            response = client.initiate_auth(
                ClientId=settings.cognito_client_id,
                AuthFlow="USER_PASSWORD_AUTH",
                AuthParameters={
                    "USERNAME": email,
                    "PASSWORD": password,
                    **({"SECRET_HASH": self._secret_hash(email)} if settings.cognito_client_secret else {}),
                },
            )
        except client.exceptions.NotAuthorizedException:
            raise HTTPException(status_code=401, detail="Invalid email or password") from None
        except client.exceptions.UserNotConfirmedException:
            raise HTTPException(
                status_code=403,
                detail="Email not verified. Enter the confirmation code sent to your email.",
            ) from None

        return response["AuthenticationResult"]

    async def login(self, email: str, password: str) -> tuple[AuthUser, AuthTokens]:
        email = validate_email_format(email)
        validate_password_for_login(password)
        try:
            await resolve_login_email(self.db, email)
        except HTTPException as exc:
            # Cognito account may exist before Neon user row (e.g. after a failed confirm).
            if exc.status_code != 401 or exc.detail != "Email not registered":
                raise

        auth_result = self._initiate_password_auth(email, password)
        return await self._complete_auth_from_tokens(auth_result, fallback_email=email)

    @property
    def google_oauth_enabled(self) -> bool:
        return bool(settings.cognito_domain and settings.cognito_client_secret)

    def get_oauth_config(self) -> dict:
        if not self.google_oauth_enabled:
            return {"google_enabled": False}
        return {
            "google_enabled": True,
            "apple_enabled": settings.apple_sign_in_enabled,
            "client_id": settings.cognito_client_id,
            "cognito_domain": settings.cognito_domain,
            "region": settings.aws_region,
        }

    async def exchange_oauth_code(self, code: str, redirect_uri: str) -> tuple[AuthUser, AuthTokens]:
        if not self.google_oauth_enabled:
            raise HTTPException(status_code=501, detail="Google sign-in is not configured")

        token_url = (
            f"https://{settings.cognito_domain}.auth.{settings.aws_region}.amazoncognito.com/oauth2/token"
        )
        data = {
            "grant_type": "authorization_code",
            "client_id": settings.cognito_client_id,
            "code": code,
            "redirect_uri": redirect_uri,
        }
        if settings.cognito_client_secret:
            data["client_secret"] = settings.cognito_client_secret

        async with httpx.AsyncClient() as client:
            response = await client.post(
                token_url,
                data=data,
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )

        if response.status_code != 200:
            # Cognito's reason (e.g. invalid_grant for a code used twice or issued to a user that is gone). No tokens here.
            try:
                reason = response.json().get("error")
            except ValueError:
                reason = None
            logger.warning("OAuth code exchange refused: status=%s error=%s", response.status_code, reason)
            raise HTTPException(status_code=401, detail="OAuth sign-in failed")

        auth_result = response.json()
        if "access_token" not in auth_result:
            raise HTTPException(status_code=401, detail="OAuth sign-in failed")

        normalized = {
            "AccessToken": auth_result["access_token"],
            "ExpiresIn": auth_result.get("expires_in"),
            "IdToken": auth_result.get("id_token"),
            "RefreshToken": auth_result.get("refresh_token"),
        }
        return await self._complete_auth_from_tokens(normalized, oauth=True)

    @staticmethod
    def _provider_email_verified(client, claims: dict, cognito_username: str) -> bool:
        """Whether the provider confirmed the email. The app client may not be allowed to read email_verified into the
        token, so a missing claim is read from the provider's user in Cognito itself."""
        if "email_verified" in claims:
            return _claim_true(claims["email_verified"])
        try:
            provider_user = client.admin_get_user(UserPoolId=settings.cognito_user_pool_id, Username=cognito_username)
        except client.exceptions.UserNotFoundException:
            return False
        attrs = {attr["Name"]: attr["Value"] for attr in provider_user.get("UserAttributes", [])}
        return _claim_true(attrs.get("email_verified"))

    @staticmethod
    def _provider_user_of(client, member: User) -> dict | None:
        """The Cognito user of a member who joined with Google or Apple and has no password, if its email was
        confirmed by that provider."""
        if not member.cognito_sub or not _SUB.match(member.cognito_sub):
            return None
        found = client.list_users(UserPoolId=settings.cognito_user_pool_id, Filter=f'sub = "{member.cognito_sub}"', Limit=1)
        for cognito_user in found.get("Users", []):
            attrs = {attr["Name"]: attr["Value"] for attr in cognito_user.get("Attributes", [])}
            same_email = attrs.get("email", "").strip().lower() == (member.email or "").strip().lower()
            if same_email and _claim_true(attrs.get("email_verified")):
                return cognito_user
        return None

    async def _link_to_existing_account(self, claims: dict) -> None:
        """A first Google or Apple sign-in with the email of an existing account joins that account, whether it has
        a password or was opened with the other provider.

        Cognito makes the new sign-in a separate user. It is replaced by a link to the existing account, and the
        member is sent through the provider once more (409 oauth_account_linked), which then signs in to the existing
        account with its own sub. Nothing happens for a sign-in that is already linked, or for a new email.
        """
        identity = _federated_identity(claims)
        cognito_username = str(claims.get("cognito:username") or "")
        if not identity or not cognito_username.lower().startswith(f"{identity[0].lower()}_"):
            return
        email = (claims.get("email") or "").strip().lower()
        if not email:
            return
        if await self.db.scalar(select(SignInLink.id).where(SignInLink.cognito_sub == claims.get("sub"))):
            return  # connected to an account by its owner, whatever its email is
        client = self._cognito_client()
        try:
            native = client.admin_get_user(UserPoolId=settings.cognito_user_pool_id, Username=email)
        except client.exceptions.UserNotFoundException:
            native = None
        member = await self.db.scalar(
            select(User).where(
                func.lower(User.email) == email,
                or_(User.cognito_sub.is_(None), User.cognito_sub != claims.get("sub")),
            )
        )
        if native and native.get("UserStatus") != "CONFIRMED" and not member:
            # A sign-up that never confirmed its code: the provider proves the email, so its account takes it.
            client.admin_delete_user(UserPoolId=settings.cognito_user_pool_id, Username=native["Username"])
            return
        if not native and not member:
            return
        target = native or (self._provider_user_of(client, member) if member else None)
        if not target or not member or not self._provider_email_verified(client, claims, cognito_username):
            raise HTTPException(status_code=409, detail="Email already registered")
        client.admin_delete_user(UserPoolId=settings.cognito_user_pool_id, Username=cognito_username)
        client.admin_link_provider_for_user(
            UserPoolId=settings.cognito_user_pool_id,
            DestinationUser={"ProviderName": "Cognito", "ProviderAttributeValue": target["Username"]},
            SourceUser={"ProviderName": identity[0], "ProviderAttributeName": "Cognito_Subject", "ProviderAttributeValue": identity[1]},
        )
        raise HTTPException(status_code=409, detail="oauth_account_linked")

    async def _complete_auth_from_tokens(
        self,
        auth_result: dict,
        *,
        fallback_email: str = "",
        oauth: bool = False,
    ) -> tuple[AuthUser, AuthTokens]:
        access_token = auth_result.get("AccessToken") or auth_result.get("access_token")
        if not access_token:
            raise HTTPException(status_code=401, detail="Invalid auth response")

        access_payload = await self._decode_access_token(access_token)
        cognito_sub = access_payload["sub"]

        profile_payload = access_payload
        id_token = auth_result.get("IdToken") or auth_result.get("id_token")
        if id_token:
            profile_payload = await self._decode_id_token(id_token, access_token)

        if oauth:
            await self._link_to_existing_account(profile_payload)
        from_provider = oauth and _federated_identity(profile_payload) is not None

        lookup_email = profile_payload.get("email") or fallback_email
        attrs: dict[str, str] = {}
        if lookup_email and not from_provider and (not profile_payload.get("preferred_username") or not profile_payload.get("name")):
            try:
                attrs = self._fetch_cognito_user_attributes(lookup_email)
            except Exception:
                attrs = {}

        token_email, username, full_name = self._profile_from_claims(profile_payload, lookup_email, attrs)
        tokens = AuthTokens(
            access_token=access_token,
            refresh_token=auth_result.get("RefreshToken") or auth_result.get("refresh_token"),
            expires_in=auth_result.get("ExpiresIn") or auth_result.get("expires_in"),
        )
        if from_provider and id_token and not await self._member_by_sub(cognito_sub):
            suggestion = "" if _is_relay_email(token_email) else _suggest_username(token_email.split("@", 1)[0])
            if suggestion:
                suggestion = await self._ensure_unique_username(suggestion)
            raise GoogleSignupRequired(
                tokens=tokens, id_token=id_token, suggested_username=suggestion, full_name=_provider_full_name(profile_payload)
            )
        user = await self._get_or_create_user(cognito_sub, token_email, username, full_name)
        return self._to_auth_user(user), tokens

    async def _pending_claims(self, access_token: str, id_token: str) -> dict:
        """The claims of a Google or Apple sign-in that no member has yet, checked again from its tokens."""
        try:
            access_payload = await self._decode_access_token(access_token)
            claims = await self._decode_id_token(id_token, access_token)
        except HTTPException as exc:
            raise HTTPException(status_code=400, detail="google_signup_expired") from exc
        if claims.get("sub") != access_payload["sub"] or _federated_identity(claims) is None:
            raise HTTPException(status_code=400, detail="google_signup_expired")
        return claims

    async def connect_sign_in(self, user_id: uuid.UUID, *, access_token: str, id_token: str) -> None:
        """Connect a Google or Apple sign-in to the account the person is signed in to. Holding the tokens of both is
        the proof that both are theirs, so the emails do not have to match (Apple may hide the address)."""
        claims = await self._pending_claims(access_token, id_token)
        owner = await self._member_by_sub(claims["sub"])
        if owner:
            if owner.id == user_id:
                return
            raise HTTPException(status_code=409, detail="sign_in_already_used")
        provider = _federated_identity(claims)[0]
        self.db.add(SignInLink(user_id=user_id, cognito_sub=claims["sub"], provider=provider[:32]))
        try:
            await self.db.commit()
        except IntegrityError:
            await self.db.rollback()  # connected a moment ago by another request
            raise HTTPException(status_code=409, detail="sign_in_already_used") from None

    async def complete_google_signup(
        self, *, access_token: str, id_token: str, refresh_token: str | None, expires_in: int | None, username: str,
        full_name: str | None = None,
    ) -> tuple[AuthUser, AuthTokens]:
        """Create the member for a Google or Apple sign-in, once they chose a username and accepted the terms."""
        from app.services.auth_lookup import check_username_availability

        claims = await self._pending_claims(access_token, id_token)
        sub = claims["sub"]
        if await self._member_by_sub(sub):
            raise HTTPException(status_code=409, detail="account_setup_done")
        email = (claims.get("email") or "").strip().lower()
        if not email:
            raise HTTPException(status_code=400, detail="google_signup_expired")
        if await self.db.scalar(select(User.id).where(func.lower(User.email) == email)):
            raise HTTPException(status_code=409, detail="Email already registered")
        check = await check_username_availability(self.db, username, email)
        if not check["valid"]:
            validate_username(username)  # raises the specific reason
        if not check["available"]:
            raise HTTPException(status_code=409, detail="Username already taken")
        name = _provider_full_name(claims)
        if not name and full_name and full_name.strip():
            name = " ".join(validate_full_name(full_name).split())
        user = User(cognito_sub=sub, email=email, username=check["username"], full_name=name or check["username"])
        self.db.add(user)
        await self.db.flush()
        self.db.add(ProfileSettings(user_id=user.id))
        await self.db.commit()
        await self.db.refresh(user)
        return self._to_auth_user(user), AuthTokens(access_token=access_token, refresh_token=refresh_token, expires_in=expires_in)

    async def verify_token(self, token: str) -> AuthUser:
        payload = await self._decode_access_token(token)
        cognito_sub = payload["sub"]
        user = await self._member_by_sub(cognito_sub)
        if not user:
            raise HTTPException(status_code=401, detail="User not found")
        return self._to_auth_user(user)

    async def forgot_password(self, email: str) -> None:
        email = email.lower().strip()
        if not self._cognito_user_is_confirmed_sync(email):
            return

        await cleanup_expired_password_resets(self.db)
        await create_or_refresh_password_reset(self.db, email=email)

    async def reset_password(self, email: str, code: str, new_password: str) -> None:
        email = email.lower().strip()
        pending = await verify_password_reset_code(self.db, email=email, code=code)

        attrs = self._fetch_cognito_user_attributes(email)
        username = (attrs.get("preferred_username") or email.split("@", 1)[0]).strip()
        validate_password_for_registration(new_password, email, username)

        client = self._cognito_client()
        try:
            client.admin_set_user_password(
                UserPoolId=settings.cognito_user_pool_id,
                Username=email,
                Password=new_password,
                Permanent=True,
            )
        except client.exceptions.InvalidPasswordException as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except client.exceptions.UserNotFoundException:
            raise HTTPException(status_code=400, detail="Invalid verification code") from None

        await delete_password_reset(self.db, pending)

    async def change_password(
        self,
        user_id: uuid.UUID,
        current_password: str,
        new_password: str,
        access_token: str | None = None,
    ) -> None:
        if not access_token:
            raise HTTPException(status_code=400, detail="Access token required to change password")

        client = self._cognito_client()
        user = await self.db.get(User, user_id)
        if user and (await self._decode_access_token(access_token))["sub"] != user.cognito_sub:
            # Signed in through a connected Google or Apple: Cognito changes a password only for the user who holds it.
            result = self._initiate_password_auth(user.email, current_password)
            client.change_password(
                PreviousPassword=current_password, ProposedPassword=new_password, AccessToken=result["AccessToken"]
            )
            if result.get("RefreshToken"):
                await self.revoke_refresh_token(result["RefreshToken"])
            return
        client.change_password(
            PreviousPassword=current_password,
            ProposedPassword=new_password,
            AccessToken=access_token,
        )

    async def refresh_tokens(self, refresh_token: str, access_token: str | None = None) -> AuthTokens:
        oauth_tokens = await self._refresh_via_oauth(refresh_token)
        if oauth_tokens:
            return oauth_tokens

        username = _username_from_access_token(access_token)
        if not username:
            raise HTTPException(status_code=401, detail="Invalid refresh token")
        return self._refresh_via_initiate_auth(refresh_token, username)

    async def verify_password(self, user_id: uuid.UUID, password: str) -> None:
        """Signs in once with the password to check it, then revokes that sign-in's refresh token at once."""
        user = await self.db.get(User, user_id)
        if not user or not user.email:
            raise HTTPException(status_code=400, detail="Current password is incorrect")
        try:
            result = self._initiate_password_auth(user.email, password)
        except HTTPException as exc:
            if exc.status_code in (401, 403):
                raise HTTPException(status_code=400, detail="Current password is incorrect") from None
            raise
        refresh_token = result.get("RefreshToken")
        if refresh_token:
            await self.revoke_refresh_token(refresh_token)

    async def revoke_refresh_token(self, refresh_token: str) -> None:
        client = self._cognito_client()
        try:
            kwargs = {
                "Token": refresh_token,
                "ClientId": settings.cognito_client_id,
            }
            if settings.cognito_client_secret:
                kwargs["ClientSecret"] = settings.cognito_client_secret
            client.revoke_token(**kwargs)
        except Exception:
            return

    async def _refresh_via_oauth(self, refresh_token: str) -> AuthTokens | None:
        if not settings.cognito_domain:
            return None
        token_url = (
            f"https://{settings.cognito_domain}.auth.{settings.aws_region}.amazoncognito.com/oauth2/token"
        )
        data = {
            "grant_type": "refresh_token",
            "client_id": settings.cognito_client_id,
            "refresh_token": refresh_token,
        }
        if settings.cognito_client_secret:
            data["client_secret"] = settings.cognito_client_secret
        async with httpx.AsyncClient() as client:
            response = await client.post(
                token_url,
                data=data,
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )
        if response.status_code != 200:
            return None
        body = response.json()
        access = body.get("access_token")
        if not access:
            return None
        return AuthTokens(
            access_token=access,
            refresh_token=body.get("refresh_token") or refresh_token,
            expires_in=body.get("expires_in"),
        )

    def _refresh_via_initiate_auth(self, refresh_token: str, username: str) -> AuthTokens:
        client = self._cognito_client()
        params = {"REFRESH_TOKEN": refresh_token}
        if settings.cognito_client_secret:
            params["SECRET_HASH"] = self._secret_hash(username)
        try:
            response = client.initiate_auth(
                ClientId=settings.cognito_client_id,
                AuthFlow="REFRESH_TOKEN_AUTH",
                AuthParameters=params,
            )
        except (client.exceptions.NotAuthorizedException, client.exceptions.UserNotFoundException):
            raise HTTPException(status_code=401, detail="Invalid refresh token") from None
        except Exception as exc:
            code = _aws_error_code(exc)
            logger.warning("Cognito refresh failed: %s", code or type(exc).__name__)
            # Busy or unreachable is not a refused session: 401 here would sign the member out. Any other answer
            # will not change by trying again, so the member has to sign in.
            if code and code not in _TRANSIENT_COGNITO_ERRORS:
                raise HTTPException(status_code=401, detail="Invalid refresh token") from exc
            raise HTTPException(status_code=503, detail="sign_in_unavailable") from exc

        result = response.get("AuthenticationResult") or {}
        access = result.get("AccessToken")
        if not access:
            raise HTTPException(status_code=401, detail="Invalid refresh token")
        return AuthTokens(
            access_token=access,
            refresh_token=result.get("RefreshToken") or refresh_token,
            expires_in=result.get("ExpiresIn"),
        )

    def _secret_hash(self, username: str) -> str:
        import base64
        import hashlib
        import hmac

        message = username + settings.cognito_client_id
        dig = hmac.new(
            settings.cognito_client_secret.encode("utf-8"),
            message.encode("utf-8"),
            hashlib.sha256,
        ).digest()
        return base64.b64encode(dig).decode()
