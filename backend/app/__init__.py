from time import time

from flask import Flask, abort, jsonify, request, session
from flask_login import LoginManager, current_user
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix

from . import config, storage
from .extensions import db, migrate
from .models import Document, Identity, Role, User
from .routes_auth import bp_auth, configure_oidc
from .routes_admin import bp_admin, bp_admin_orders, bp_orders
from .routes_memberships import bp_mem
from .routes_pins import bp_pins
from .routes_pins_request import bp_requests
from .categories import bp_categories
from .pennes import bp_admin_penne, bp_user_penne
from .committee import bp_committee


def create_app():
    app = Flask(__name__)
    app.config.from_mapping(config.settings())
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=0, x_proto=1, x_host=0)
    db.init_app(app)
    migrate.init_app(app, db)
    configure_oidc(app)
    login_manager = LoginManager(app)

    @login_manager.unauthorized_handler
    def unauthorized():
        return jsonify(error="Connexion requise."), 401

    @login_manager.user_loader
    def load_user(user_id):
        if time() >= session.get("expires", 0):
            return None
        return db.session.execute(
            db.select(User).join(Identity).filter(
                User.id == user_id, User.is_active.is_(True), User.role != Role.ATTENTE,
                Identity.id == session.get("identity"),
                Identity.issuer == app.config["OIDC_ISSUER"],
            )
        ).scalar_one_or_none()

    @app.before_request
    def security():
        # Browser writes must come from the configured HTTPS origin. Sibling
        # validation domains count as same-site but are not the same origin.
        mutation = request.method not in {"GET", "HEAD", "OPTIONS"}
        if app.config["CAP_READ_ONLY"] and mutation and request.endpoint != "auth.logout":
            return jsonify(error="Consultation seule. Les commandes restent sur le site CAP actuel."), 403
        if mutation and request.headers.get("Origin") != app.config["PUBLIC_BASE_URL"]:
            abort(403)
        if (
            request.path.startswith("/api/admin/")
            or (mutation and request.blueprint in {"pins", "categories", "committee"})
            or (request.blueprint == "pins_requests" and request.method in {"PATCH", "DELETE"})
        ):
            if not current_user.is_authenticated:
                return unauthorized()
            if current_user.role != Role.ADMIN:
                abort(403)

    @app.after_request
    def privacy(response):
        response.headers["Cache-Control"] = "private, no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        return response

    @app.errorhandler(HTTPException)
    def http_error(error):
        return jsonify(error=error.description), error.code

    @app.get("/api/health")
    def health():
        return {"ok": True}

    @app.get("/api/ready")
    def ready():
        if not storage.uploads().is_dir() or db.session.get(Document, "pins") is None:
            return {"ok": False}, 503
        return {"ok": True}

    app.add_url_rule("/uploads/<name>", view_func=storage.get_upload)
    for bp in (
        bp_auth, bp_admin, bp_mem, bp_pins, bp_admin_orders, bp_orders,
        bp_requests, bp_categories, bp_admin_penne, bp_user_penne, bp_committee,
    ):
        app.register_blueprint(bp)
    return app
