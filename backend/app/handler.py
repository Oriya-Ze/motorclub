"""AWS Lambda entrypoint (API Gateway HTTP API + Mangum)."""

from app import jwks_prefetch

# Start downloading the Cognito keys first, so the download runs while the app below is still importing.
jwks_prefetch.start()

from mangum import Mangum  # noqa: E402

from app.main import app  # noqa: E402

# The app's lifespan only closes the database on shutdown. Running it on every invocation would throw away the
# warm connection each time, so the Lambda instance keeps it until AWS retires the instance.
_asgi = Mangum(app, lifespan="off")

# EventBridge invokes the function with {"motorclub_task": "bot_tick"} every 30 minutes (motorclub-infra). It is
# turned into an internal HTTP request so the tick runs on the same event loop and database pool as the API.
# The top-level "motorclub_internal" key marks it: API Gateway events never have it, so a request from outside
# cannot reach the internal route.
INTERNAL_TASKS = {
    "bot_tick": "/api/v1/internal/bots/tick",
    # Vehicle passport (app/services/vehicle_care.py): hourly; it works only 09:00–21:00 Israel time.
    "vehicle_hourly": "/api/v1/internal/vehicles/hourly",
    # Synced shops (app/services/product_feeds.py): hourly, for every feed an admin turned on.
    "feed_sync": "/api/v1/internal/feeds/sync",
    # Uploads nobody published (app/services/unused_uploads.py): hourly. With "dry_run": true it only reports.
    "unused_uploads": "/api/v1/internal/media/unused",
    # Pushes to the iPhone app (app/services/push.py): invoked asynchronously by the API itself, with notification ids.
    "push": "/api/v1/internal/push/send",
}


def _internal_event(task: str, path: str, query: str = "", ids: list | None = None) -> dict:
    return {
        "version": "2.0",
        "routeKey": f"POST {path}",
        "rawPath": path,
        "rawQueryString": query,
        "headers": {"host": "internal", "content-type": "application/json"},
        "requestContext": {"http": {"method": "POST", "path": path, "protocol": "HTTP/1.1", "sourceIp": "127.0.0.1"}},
        "body": "",
        "isBase64Encoded": False,
        "motorclub_internal": task,
        "motorclub_ids": ids or [],
    }


def handler(event, context):
    task = event.get("motorclub_task") if isinstance(event, dict) else None
    if task in INTERNAL_TASKS:
        ids = event.get("ids") if isinstance(event.get("ids"), list) else None
        event = _internal_event(task, INTERNAL_TASKS[task], "dry_run=true" if event.get("dry_run") is True else "", ids)
    return _asgi(event, context)
