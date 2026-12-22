import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import DBAPIError

from app.config import settings
from app.database import check_db_connection, close_db
from app.logging_config import setup_logging
from app.middleware import RequestLoggingMiddleware
from app.services.push import PushAfterResponse
from app.routers import auth, admin, bots, business_profile, product_feeds, events_marketplace, garage, groups_forums, media, messages, posts, push, reports, social, uploads, users, vehicle_catalog, vehicle_passport

setup_logging(settings.log_level)


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    await close_db()


# The interactive docs and schema describe every endpoint, so they are served only locally.
_docs_enabled = settings.is_local

app = FastAPI(
    title="MotorClub IL API",
    description="Israeli car community platform API",
    version=settings.app_version,
    lifespan=lifespan,
    docs_url="/docs" if _docs_enabled else None,
    redoc_url="/redoc" if _docs_enabled else None,
    openapi_url="/openapi.json" if _docs_enabled else None,
)

# Innermost of the three: pushes for what a request committed go out after it has answered.
app.add_middleware(PushAfterResponse)
app.add_middleware(RequestLoggingMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# PostgreSQL refuses a NUL character in text (22021) and in JSON (22P05).
_INVALID_TEXT_SQLSTATES = frozenset({"22021", "22P05"})


@app.exception_handler(DBAPIError)
async def invalid_text_is_a_bad_request(_request: Request, exc: DBAPIError):
    """Text the database cannot hold is a bad request. Any other database error stays a 500."""
    if getattr(exc.orig, "sqlstate", None) in _INVALID_TEXT_SQLSTATES:
        return JSONResponse(status_code=400, content={"detail": "invalid_characters"})
    raise exc


app.include_router(auth.router, prefix="/api/v1")
app.include_router(posts.router, prefix="/api/v1")
app.include_router(groups_forums.groups_router, prefix="/api/v1")
app.include_router(groups_forums.forums_router, prefix="/api/v1")
app.include_router(events_marketplace.events_router, prefix="/api/v1")
app.include_router(events_marketplace.marketplace_router, prefix="/api/v1")
app.include_router(events_marketplace.businesses_router, prefix="/api/v1")
app.include_router(events_marketplace.services_router, prefix="/api/v1")
app.include_router(events_marketplace.workshops_router, prefix="/api/v1")
app.include_router(business_profile.router, prefix="/api/v1")
app.include_router(users.router, prefix="/api/v1")
app.include_router(push.router, prefix="/api/v1")
app.include_router(push.internal_router, prefix="/api/v1")
app.include_router(admin.router, prefix="/api/v1")
app.include_router(bots.admin_router, prefix="/api/v1")
app.include_router(bots.internal_router, prefix="/api/v1")
app.include_router(product_feeds.admin_router, prefix="/api/v1")
app.include_router(product_feeds.internal_router, prefix="/api/v1")
app.include_router(reports.router, prefix="/api/v1")
app.include_router(messages.router, prefix="/api/v1")
app.include_router(media.router, prefix="/api/v1")
app.include_router(media.internal_router, prefix="/api/v1")
app.include_router(uploads.router, prefix="/api/v1")
app.include_router(vehicle_passport.router, prefix="/api/v1")
app.include_router(vehicle_passport.reminders_router, prefix="/api/v1")
app.include_router(vehicle_passport.internal_router, prefix="/api/v1")
app.include_router(garage.router, prefix="/api/v1")
app.include_router(vehicle_catalog.router, prefix="/api/v1")
app.include_router(social.notifications_router, prefix="/api/v1")
app.include_router(social.stories_router, prefix="/api/v1")
app.include_router(social.explore_router, prefix="/api/v1")

if settings.is_local and settings.media_storage_provider == "local":
    os.makedirs(settings.upload_dir, exist_ok=True)
    app.mount("/uploads", StaticFiles(directory=settings.upload_dir), name="uploads")


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "service": settings.service_name,
        "version": settings.app_version,
        "auth_provider": settings.auth_provider,
    }


@app.get("/health/live")
async def health_live():
    return {"status": "ok"}


@app.get("/health/ready")
async def health_ready(response: Response):
    if await check_db_connection():
        return {"status": "ready"}
    response.status_code = 503
    return {"status": "not_ready"}
