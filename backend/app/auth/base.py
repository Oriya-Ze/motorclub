from abc import ABC, abstractmethod
from dataclasses import dataclass
from uuid import UUID

from fastapi import HTTPException


@dataclass
class AuthUser:
    id: UUID
    email: str
    username: str
    full_name: str
    cognito_sub: str | None = None


@dataclass
class AuthTokens:
    access_token: str
    refresh_token: str | None = None
    token_type: str = "bearer"
    expires_in: int | None = None


class AuthProvider(ABC):
    @abstractmethod
    async def register(self, email: str, username: str, full_name: str, password: str) -> AuthUser | None:
        pass

    @abstractmethod
    async def login(self, email: str, password: str) -> tuple[AuthUser, AuthTokens]:
        pass

    @abstractmethod
    async def verify_token(self, token: str) -> AuthUser:
        pass

    @abstractmethod
    async def forgot_password(self, email: str) -> None:
        pass

    @abstractmethod
    async def reset_password(self, email: str, code: str, new_password: str) -> None:
        pass

    @abstractmethod
    async def change_password(self, user_id: UUID, current_password: str, new_password: str) -> None:
        pass

    async def verify_password(self, user_id: UUID, password: str) -> None:
        """Raises 400 "Current password is incorrect" unless the password is the member's current one."""
        raise HTTPException(status_code=501, detail="Password check is not available")

    @abstractmethod
    async def refresh_tokens(self, refresh_token: str, access_token: str | None = None) -> AuthTokens:
        pass

    @abstractmethod
    async def revoke_refresh_token(self, refresh_token: str) -> None:
        pass

    async def delete_identity(self, email: str, cognito_subs: list[str] | None = None) -> None:
        """Remove the sign-in identities for a deleted account. Local accounts live only in the database."""
        return None
