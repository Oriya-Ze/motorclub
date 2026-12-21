from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_auth_provider
from app.auth.cognito import CognitoAuthProvider, GoogleSignupRequired
from app.auth.base import AuthTokens
from app.config import settings
from app.database import get_db
from app.deps import get_current_user, get_user_model, user_to_private, user_to_public
from app.models import User
from app.rate_limit import _client_ip, enforce_rate_limit
from app.schemas import (
    AccountSetupRequest,
    AppSignInCodeRequest,
    AppSignInCodeResponse,
    AppSignInExchange,
    AuthResponse,
    GoogleSignupComplete,
    GoogleSignupPending,
    ChangePasswordRequest,
    VerifyPasswordRequest,
    ConfirmSignUpRequest,
    ConnectSignInRequest,
    ForgotPasswordRequest,
    LoginRequest,
    LogoutRequest,
    OAuthCallbackRequest,
    OAuthConfigResponse,
    RegisterRequest,
    RefreshRequest,
    ResendConfirmationRequest,
    ResetPasswordRequest,
    UserPrivate,
    UserPublic,
    UsernameCheckResponse,
)
from app.services.app_sign_in import create_code, redeem_code
from app.services.auth_lookup import check_username_availability
from app.services.refresh_tokens import issue_session
from app.services.turnstile import verify_turnstile_token

router = APIRouter(prefix="/auth", tags=["auth"])
security = HTTPBearer(auto_error=False)


def _session_response(user: User, tokens: AuthTokens) -> AuthResponse:
    return AuthResponse(
        user=user_to_private(user),
        access_token=tokens.access_token,
        refresh_token=tokens.refresh_token,
        token_type=tokens.token_type,
        expires_in=tokens.expires_in,
    )


async def _require_captcha(request: Request, token: str | None) -> None:
    if not settings.turnstile_enabled:
        return
    await verify_turnstile_token(token or "", _client_ip(request))


@router.get("/check-username", response_model=UsernameCheckResponse)
async def check_username(
    request: Request,
    username: str = Query(min_length=1, max_length=30),
    email: str | None = Query(default=None, max_length=255),
    db: AsyncSession = Depends(get_db),
):
    await enforce_rate_limit(request, "auth:check-username", limit=60, window_seconds=3600)
    await enforce_rate_limit(
        request,
        "auth:check-username:name",
        identifier=username.strip().lower(),
        limit=30,
        window_seconds=3600,
    )
    result = await check_username_availability(db, username, email)
    return UsernameCheckResponse(**result)


@router.post("/register", response_model=AuthResponse)
async def register(body: RegisterRequest, request: Request, db: AsyncSession = Depends(get_db)):
    await _require_captcha(request, body.captcha_token)
    await enforce_rate_limit(request, "auth:register", limit=10, window_seconds=3600)
    await enforce_rate_limit(
        request,
        "auth:register:email",
        identifier=body.email,
        limit=5,
        window_seconds=3600,
    )
    provider = get_auth_provider(db)

    if isinstance(provider, CognitoAuthProvider):
        await provider.register(body.email, body.username, body.full_name, body.password)
        return AuthResponse(
            confirmation_required=True,
        )

    auth_user = await provider.register(body.email, body.username, body.full_name, body.password)

    result = await db.execute(select(User).where(User.id == auth_user.id))
    user = result.scalar_one()

    tokens = await issue_session(db, user)
    return _session_response(user, tokens)


@router.post("/confirm", response_model=AuthResponse)
async def confirm_sign_up(body: ConfirmSignUpRequest, request: Request, db: AsyncSession = Depends(get_db)):
    await enforce_rate_limit(request, "auth:confirm", limit=15, window_seconds=3600)
    provider = get_auth_provider(db)
    if not isinstance(provider, CognitoAuthProvider):
        raise HTTPException(status_code=501, detail="Account confirmation is only available with Cognito auth")

    auth_user, tokens = await provider.confirm_sign_up(body.email, body.code, body.password)

    result = await db.execute(select(User).where(User.id == auth_user.id))
    user = result.scalar_one()

    return _session_response(user, tokens)


@router.post("/resend-confirmation")
async def resend_confirmation(
    body: ResendConfirmationRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    await enforce_rate_limit(request, "auth:resend", limit=8, window_seconds=3600)
    await enforce_rate_limit(
        request,
        "auth:resend:email",
        identifier=body.email,
        limit=5,
        window_seconds=3600,
    )
    provider = get_auth_provider(db)
    if not isinstance(provider, CognitoAuthProvider):
        raise HTTPException(status_code=501, detail="Account confirmation is only available with Cognito auth")

    await provider.resend_confirmation(body.email)
    return {"message": "If the email is pending verification, a new code was sent"}


@router.post("/login", response_model=AuthResponse)
async def login(body: LoginRequest, request: Request, db: AsyncSession = Depends(get_db)):
    await _require_captcha(request, body.captcha_token)
    await enforce_rate_limit(request, "auth:login", limit=30, window_seconds=3600)
    await enforce_rate_limit(
        request,
        "auth:login:email",
        identifier=body.email,
        limit=15,
        window_seconds=3600,
    )
    provider = get_auth_provider(db)
    auth_user, tokens = await provider.login(body.email, body.password)

    result = await db.execute(select(User).where(User.id == auth_user.id))
    user = result.scalar_one()

    return _session_response(user, tokens)


@router.get("/oauth/config", response_model=OAuthConfigResponse)
async def oauth_config(db: AsyncSession = Depends(get_db)):
    provider = get_auth_provider(db)
    if isinstance(provider, CognitoAuthProvider):
        config = provider.get_oauth_config()
    else:
        config = {"google_enabled": False}
    return OAuthConfigResponse(
        **config,
        turnstile_enabled=settings.turnstile_enabled,
        turnstile_site_key=settings.turnstile_site_key or None,
    )


@router.post("/oauth/callback", response_model=AuthResponse)
async def oauth_callback(body: OAuthCallbackRequest, db: AsyncSession = Depends(get_db)):
    provider = get_auth_provider(db)
    if not isinstance(provider, CognitoAuthProvider):
        raise HTTPException(status_code=501, detail="OAuth sign-in is only available with Cognito auth")

    try:
        auth_user, tokens = await provider.exchange_oauth_code(body.code, body.redirect_uri)
    except GoogleSignupRequired as pending:
        # Nothing is saved yet: the person chooses a username and accepts the terms, then /google/complete.
        return AuthResponse(
            google_signup=GoogleSignupPending(
                access_token=pending.tokens.access_token,
                id_token=pending.id_token,
                refresh_token=pending.tokens.refresh_token,
                expires_in=pending.tokens.expires_in,
                suggested_username=pending.suggested_username,
                full_name=pending.full_name,
            )
        )

    result = await db.execute(select(User).where(User.id == auth_user.id))
    user = result.scalar_one()

    return _session_response(user, tokens)


@router.post("/refresh", response_model=AuthResponse)
async def refresh_session(body: RefreshRequest, request: Request, db: AsyncSession = Depends(get_db)):
    await enforce_rate_limit(request, "auth:refresh", limit=60, window_seconds=3600)
    provider = get_auth_provider(db)
    tokens = await provider.refresh_tokens(body.refresh_token, body.access_token)
    return AuthResponse(
        access_token=tokens.access_token,
        refresh_token=tokens.refresh_token,
        token_type=tokens.token_type,
        expires_in=tokens.expires_in,
    )


@router.post("/logout")
async def logout(body: LogoutRequest, db: AsyncSession = Depends(get_db)):
    provider = get_auth_provider(db)
    await provider.revoke_refresh_token(body.refresh_token)
    return {"message": "Logged out"}


@router.get("/me", response_model=UserPrivate)
async def me(user: User = Depends(get_user_model)):
    return user_to_private(user)


@router.post("/forgot-password")
async def forgot_password(body: ForgotPasswordRequest, request: Request, db: AsyncSession = Depends(get_db)):
    await enforce_rate_limit(request, "auth:forgot", limit=3, window_seconds=3600)
    await enforce_rate_limit(
        request,
        "auth:forgot:email",
        identifier=body.email,
        limit=5,
        window_seconds=3600,
    )
    provider = get_auth_provider(db)
    await provider.forgot_password(body.email)
    return {"message": "If the email exists, a verification code was sent to your email"}


@router.post("/reset-password")
async def reset_password(body: ResetPasswordRequest, db: AsyncSession = Depends(get_db)):
    provider = get_auth_provider(db)
    await provider.reset_password(body.email, body.code, body.new_password)
    return {"message": "Password reset successfully"}


@router.post("/verify-password")
async def verify_password(
    body: VerifyPasswordRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    """Settings › security: the current password is checked before the new-password fields open."""
    await enforce_rate_limit(request, "auth:verify-password", identifier=str(user.id), limit=10, window_seconds=900)
    await get_auth_provider(db).verify_password(user.id, body.password)
    return {"ok": True}


@router.post("/change-password")
async def change_password(
    body: ChangePasswordRequest,
    db: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
):
    provider = get_auth_provider(db)
    access_token = credentials.credentials if credentials else None
    if isinstance(provider, CognitoAuthProvider):
        await provider.change_password(user.id, body.current_password, body.new_password, access_token)
    else:
        await provider.change_password(user.id, body.current_password, body.new_password)
    return {"message": "Password changed successfully"}


@router.post("/account-setup", response_model=UserPrivate)
async def account_setup(
    body: AccountSetupRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    """A member who joined with Google chooses a username and accepts the terms, once."""
    user = await db.get(User, user.id) or user
    if not user.account_setup_pending:
        raise HTTPException(status_code=409, detail="account_setup_done")
    if not body.accept_terms:
        raise HTTPException(status_code=400, detail="terms_required")
    check = await check_username_availability(db, body.username, user.email)
    same = check["username"].lower() == (user.username or "").lower()
    if not check["valid"]:
        from app.auth.validation import validate_username

        validate_username(body.username)  # raises the specific reason
    if not check["available"] and not same:
        raise HTTPException(status_code=409, detail="Username already taken")
    user.username = check["username"]
    user.account_setup_pending = False
    await db.commit()
    await db.refresh(user)
    return user_to_private(user)


@router.post("/oauth/connect")
async def connect_sign_in(
    body: ConnectSignInRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    """"I already have an account": a new Google or Apple sign-in joins the account the person is signed in to."""
    await enforce_rate_limit(request, "auth:oauth-connect", limit=20, window_seconds=3600)
    provider = get_auth_provider(db)
    if not isinstance(provider, CognitoAuthProvider):
        raise HTTPException(status_code=501, detail="OAuth sign-in is only available with Cognito auth")
    await provider.connect_sign_in(user.id, access_token=body.access_token, id_token=body.id_token)
    return {"connected": True}


@router.post("/app/code", response_model=AppSignInCodeResponse)
async def app_sign_in_code(
    body: AppSignInCodeRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
):
    """The iPhone app signs in on the website; this gives the site a one-time code to send back to the app."""
    await enforce_rate_limit(request, "auth:app-code", identifier=str(user.id), limit=20, window_seconds=3600)
    if not credentials:
        raise HTTPException(status_code=401, detail="Not authenticated")
    code = await create_code(
        db,
        user.id,
        challenge=body.challenge,
        access_token=credentials.credentials,
        refresh_token=body.refresh_token,
    )
    return AppSignInCodeResponse(code=code)


@router.post("/app/exchange", response_model=AuthResponse)
async def app_sign_in_exchange(body: AppSignInExchange, request: Request, db: AsyncSession = Depends(get_db)):
    await enforce_rate_limit(request, "auth:app-exchange", limit=60, window_seconds=3600)
    redeemed = await redeem_code(db, body.code, body.verifier)
    user = await db.get(User, redeemed[0]) if redeemed else None
    if not redeemed or not user:
        raise HTTPException(status_code=400, detail="app_sign_in_expired")
    return AuthResponse(user=user_to_private(user), **redeemed[1])


@router.post("/google/complete", response_model=AuthResponse)
async def complete_google_signup(body: GoogleSignupComplete, request: Request, db: AsyncSession = Depends(get_db)):
    """The last step of joining with Google or Apple: the member is created only here, with the chosen username, after the
    terms were accepted."""
    await enforce_rate_limit(request, "auth:google-complete", limit=20, window_seconds=3600)
    if not body.accept_terms:
        raise HTTPException(status_code=400, detail="terms_required")
    provider = get_auth_provider(db)
    if not isinstance(provider, CognitoAuthProvider):
        raise HTTPException(status_code=501, detail="OAuth sign-in is only available with Cognito auth")
    auth_user, tokens = await provider.complete_google_signup(
        access_token=body.access_token,
        id_token=body.id_token,
        refresh_token=body.refresh_token,
        expires_in=body.expires_in,
        username=body.username,
        full_name=body.full_name,
    )
    user = await db.scalar(select(User).where(User.id == auth_user.id))
    return _session_response(user, tokens)
