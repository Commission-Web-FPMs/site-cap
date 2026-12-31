"""Settings shared by the WSGI server and the schema initialization job."""
import os
import re
from sqlalchemy.engine import make_url
from datetime import timedelta
from pathlib import Path
from urllib.parse import urlsplit


def settings():
    base = os.environ["PUBLIC_BASE_URL"]
    issuer = os.environ["OIDC_ISSUER"]
    for raw in (base, issuer):
        url = urlsplit(raw)
        if url.scheme != "https" or not url.hostname or url.username or url.query or url.fragment:
            raise ValueError("Origine publique et issuer HTTPS requis.")
    if urlsplit(base).path or not issuer.endswith("/"):
        raise ValueError("PUBLIC_BASE_URL ne doit pas avoir de chemin et OIDC_ISSUER doit finir par /.")
    secret = os.environ["SECRET_KEY"]
    if len(secret) < 32 or not os.environ["OIDC_CLIENT_ID"] or not os.environ["OIDC_CLIENT_SECRET"]:
        raise ValueError("SECRET_KEY (32 caractères minimum) et client OIDC requis.")
    directory = Path(os.environ.get("DATA_DIR", "/data"))
    if not directory.is_absolute():
        raise ValueError("DATA_DIR doit être un chemin absolu.")
    url = os.environ["DATABASE_URL"].replace("postgresql://", "postgresql+psycopg2://", 1)
    review = os.getenv("CAP_REVIEW_DATABASE", "")
    if review:
        if (not re.fullmatch(r"site_cap_review_[0-9]{8}", review)
                or base != "https://cap-main.web.magellan.fpms.ac.be"
                or directory != Path("/data/review-" + review[-8:])):
            raise ValueError("Base de consultation et volume incompatibles.")
        url = make_url(url).set(database=review)
    return dict(
        SQLALCHEMY_DATABASE_URI=url,
        CAP_READ_ONLY=bool(review),
        SQLALCHEMY_TRACK_MODIFICATIONS=False,
        SQLALCHEMY_ENGINE_OPTIONS={"pool_pre_ping": True, "hide_parameters": True},
        SECRET_KEY=secret,
        PUBLIC_BASE_URL=base,
        OIDC_ISSUER=issuer,
        OIDC_CLIENT_ID=os.environ["OIDC_CLIENT_ID"],
        OIDC_CLIENT_SECRET=os.environ["OIDC_CLIENT_SECRET"],
        DATA_DIR=directory,
        CAP_VALIDATION=not review and os.getenv("CAP_VALIDATION", "true").lower() == "true",
        SESSION_COOKIE_NAME="__Host-cap",
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=True,
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_REFRESH_EACH_REQUEST=False,
        PERMANENT_SESSION_LIFETIME=timedelta(minutes=30),
        MAX_CONTENT_LENGTH=10 * 1024 * 1024,
    )
