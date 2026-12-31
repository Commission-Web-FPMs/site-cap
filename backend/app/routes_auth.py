from time import time

from authlib.integrations.flask_client import OAuth
from authlib.common.errors import AuthlibBaseError
from flask import Blueprint, current_app, jsonify, redirect, request, session
from flask_login import login_user, logout_user, login_required, current_user
from joserfc.errors import JoseError
from requests.exceptions import RequestException
from sqlalchemy.exc import IntegrityError

from .models import Identity, Role, User, db

bp_auth = Blueprint("auth", __name__)


def configure_oidc(app):
    issuer = app.config["OIDC_ISSUER"]
    oauth = OAuth(app)
    app.extensions["cap_oidc"] = oauth.register(
        "authentik",
        client_id=app.config["OIDC_CLIENT_ID"],
        client_secret=app.config["OIDC_CLIENT_SECRET"],
        issuer=issuer,
        server_metadata_url=issuer + ".well-known/openid-configuration",
        client_kwargs={
            "scope": "openid email profile",
            "code_challenge_method": "S256",
            "default_timeout": 8,
        },
    )


def login_error(reason):
    session.clear()
    return redirect("/login/?status=" + reason, 303)


@bp_auth.route("/api/auth/oidc/login", methods=["GET", "POST"])
def login():
    session.clear()
    session["apply"] = request.method == "POST" and request.form.get("intent") == "register"
    session["started"] = int(time())
    client = current_app.extensions["cap_oidc"]
    callback = current_app.config["PUBLIC_BASE_URL"] + "/api/auth/oidc/callback"
    try:
        return client.authorize_redirect(callback)
    except (RequestException, AuthlibBaseError, ValueError):
        return login_error("unavailable")


@bp_auth.get("/api/auth/oidc/callback")
def callback():
    client = current_app.extensions["cap_oidc"]
    issuer = current_app.config["OIDC_ISSUER"]
    if (
        time() - session.get("started", 0) > 600
        or request.args.get("iss", issuer) != issuer
        or not request.args.get("code")
        or not request.args.get("state")
    ):
        return login_error("invalid")
    try:
        # Authlib validates state, PKCE, signature, nonce, issuer and audience.
        token = client.authorize_access_token(
            claims_options={"iss": {"essential": True, "value": issuer}}, leeway=30,
        )
        claims = token["userinfo"]
        sub = claims["sub"]
        if (
            "id_token" not in token or claims.get("iss") != issuer
            or not isinstance(sub, str) or not 1 <= len(sub) <= 255
            or int(claims["exp"]) <= time()
        ):
            return login_error("invalid")
    except (RequestException, AuthlibBaseError, JoseError, KeyError, TypeError, ValueError):
        return login_error("invalid")

    apply = session.pop("apply", False)
    session.clear()
    identity = Identity.query.filter_by(issuer=issuer, subject=sub).one_or_none()
    if not identity and apply and not current_app.config["CAP_READ_ONLY"]:
        # Never infer a local account or role from a name, email or OIDC group.
        identity = Identity(
            issuer=issuer, subject=sub, display_name=str(claims.get("name") or "")[:255],
            contact=str(claims.get("email") or "")[:320] or None,
        )
        db.session.add(identity)
        try:
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
        return login_error("pending")
    if not identity:
        return login_error("unlinked")
    if not identity.user_id:
        return login_error("pending")

    user = db.session.get(User, identity.user_id)
    if not user or not user.is_active or user.role == Role.ATTENTE:
        return login_error("inactive")
    session["identity"] = identity.id
    session["expires"] = min(int(claims["exp"]), int(time()) + 1800)
    if not login_user(user):
        return login_error("inactive")
    return redirect("/", 303)


@bp_auth.post("/api/auth/logout")
def logout():
    logout_user()
    session.clear()
    return jsonify(ok=True)


@bp_auth.get("/api/me")
@login_required
def me():
    return jsonify(
        member_id=current_user.member_id or "", email=current_user.email or "",
        role=current_user.role.value,
        identifiant=current_user.member_id or current_user.email,
    )


@bp_auth.get("/api/me/info")
@login_required
def me_info():
    return jsonify(
        nom=current_user.nom or "", prenom=current_user.prenom or "",
        email=current_user.email or "", member_id=current_user.member_id or "",
        identifiant=current_user.member_id or current_user.email,
    )
