"""Synthetic CAP acceptance tests. No Authentik, SMTP or production credentials."""
import io
import json
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import qrcode
from joserfc import jwt
from joserfc.jwk import RSAKey
from PIL import Image
from requests import Response
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from app import create_app
from app.bootstrap import bootstrap
from app.identities import reconcile
from app.models import Document, Identity, Membership, Order, Role, User, db

BASE = "https://cap.example.invalid"
ISSUER = "https://auth.example.invalid/application/o/cap/"
SIGNER = RSAKey.generate_key()
ORIGIN = {"Origin": BASE}


def image_file():
    data = io.BytesIO()
    Image.new("RGB", (10, 10), "blue").save(data, "PNG")
    data.seek(0)
    return data


class CapTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.directory = Path(directory.name)
        uri = "sqlite:///:memory:"
        if os.getenv("CAP_TEST_DATABASE_URL"):
            url = make_url(os.environ["CAP_TEST_DATABASE_URL"])
            if not url.database.endswith("_test") or url.get_backend_name() != "postgresql":
                self.fail("Use a dedicated PostgreSQL database ending in _test")
            url = url.set(drivername="postgresql+psycopg2")
            engine = create_engine(url)
            self.addCleanup(engine.dispose)
            schema = "cap_test_" + uuid4().hex
            with engine.begin() as conn:
                conn.execute(text(f"CREATE SCHEMA {schema}"))
            def clean_schema():
                with engine.begin() as conn:
                    conn.execute(text(f"DROP SCHEMA {schema} CASCADE"))
            self.addCleanup(clean_schema)
            uri = url.update_query_dict({"options": "-csearch_path=" + schema}).render_as_string(hide_password=False)
        settings = patch.dict(os.environ, {
            "PUBLIC_BASE_URL": BASE, "DATABASE_URL": uri,
            "OIDC_CLIENT_ID": "cap-test", "OIDC_ISSUER": ISSUER,
            "OIDC_CLIENT_SECRET": uuid4().hex, "SECRET_KEY": uuid4().hex,
            "DATA_DIR": directory.name, "CAP_VALIDATION": "true",
        })
        settings.start()
        self.addCleanup(settings.stop)
        self.app = create_app()
        self.app.testing = True
        self.client = self.app.test_client()
        self.app.config["SERVER_NAME"] = urlsplit(BASE).netloc
        self.app.config["PREFERRED_URL_SCHEME"] = "https"
        with self.app.app_context():
            self.addCleanup(db.engine.dispose)
            bootstrap()
            for user_id, role, active in [
                ("member", Role.MEMBER, True), ("admin", Role.ADMIN, True),
                ("inactive", Role.MEMBER, False), ("pending", Role.ATTENTE, True),
            ]:
                user = User(id=user_id, nom="Test", prenom=user_id, email=user_id+"@example.invalid",
                            role=role, is_active=active, password_hash="!")
                db.session.add(user)
                db.session.flush()
                db.session.add(Identity(id="id-"+user_id, subject=user_id, issuer=ISSUER, user_id=user_id))
            db.session.commit()

    def login(self, user_id="member"):
        with self.client.session_transaction() as session:
            session.clear()
            session["_user_id"] = user_id
            session["identity"] = "id-" + user_id
            session["expires"] = time.time() + 300

    def oidc(self, subject="member", register=False, override=None, signer=SIGNER, bad_state=False):
        state, seen = {}, []
        def provider(adapter, request, **kwargs):
            seen.append(request.url)
            if request.url == ISSUER + ".well-known/openid-configuration":
                payload = {
                    "issuer": ISSUER, "authorization_endpoint": ISSUER+"authorize",
                    "token_endpoint": ISSUER+"token", "jwks_uri": ISSUER+"jwks",
                    "id_token_signing_alg_values_supported": ["RS256"],
                }
            elif request.url == ISSUER+"jwks":
                payload = {"keys": [{**SIGNER.as_dict(), "kid": "cap-test"}]}
            elif request.url == ISSUER+"token":
                self.assertIn("code_verifier=", request.body)
                claims = {
                    "iss": ISSUER, "sub": subject, "aud": "cap-test", "iat": int(time.time()),
                    "exp": int(time.time()) + 300, "nonce": state["nonce"][0], "name": "Fixture",
                    "email": "admin@example.invalid", "groups": ["admin"],
                    **(override or {}),
                }
                encoded = jwt.encode({"alg": "RS256", "kid": "cap-test"}, claims, signer)
                payload = {"access_token": "fixture", "token_type": "Bearer", "id_token": encoded}
            else:
                self.fail("Unexpected outbound call")
            result = Response()
            result.status_code = 200
            result.request = request
            result._content = json.dumps(payload).encode()
            result.headers["Content-Type"] = "application/json"
            return result
        with patch("requests.adapters.HTTPAdapter.send", new=provider):
            if register:
                res = self.client.post("/api/auth/oidc/login", headers=ORIGIN, data={"intent": "register"})
            else:
                res = self.client.get("/api/auth/oidc/login")
            self.assertEqual(res.status_code, 302)
            state.update(parse_qs(urlsplit(res.location).query))
            self.assertEqual(state["code_challenge_method"], ["S256"])
            self.assertEqual(state["redirect_uri"], [BASE + "/api/auth/oidc/callback"])
            self.assertIn("nonce", state)
            self.assertNotIn("code_verifier", state)
            response = self.client.get("/api/auth/oidc/callback", query_string={
                "code": "fixture", "state": "unknown" if bad_state else state["state"][0],
            })
            if bad_state:
                self.assertNotIn(ISSUER + "token", seen)
            return response

    def test_authentik_session_and_role_changes(self):
        self.assertEqual(self.oidc().location, "/")
        self.assertEqual(self.client.get("/api/me").json["role"], "member")
        with self.client.session_transaction() as session:
            self.assertNotIn("access_token", session)
            self.assertNotIn("id_token", session)
        with self.app.app_context():
            db.session.get(User, "member").role = Role.ADMIN
            db.session.commit()
        self.assertEqual(self.client.get("/api/me").json["role"], "admin")
        with self.app.app_context():
            db.session.get(User, "member").is_active = False
            db.session.commit()
        self.assertEqual(self.client.get("/api/me").status_code, 401)

    def test_bad_oidc_data_denied(self):
        for options in [
            {"bad_state": True}, {"signer": RSAKey.generate_key()},
            {"override": {"iss": ISSUER+"other/"}}, {"override": {"aud": "other"}},
            {"override": {"exp": 1}}, {"override": {"nonce": "bad"}},
            {"subject": "inactive"}, {"subject": "pending"}, {"subject": "unknown"},
        ]:
            with self.subTest(case=list(options)):
                self.assertIn("/login/?status=", self.oidc(**options).location)
                self.assertEqual(self.client.get("/api/me").status_code, 401)
        self.assertEqual(self.client.post("/api/auth/login", headers=ORIGIN).status_code, 404)
        with self.app.app_context():
            self.assertEqual(Identity.query.count(), 4)

    def test_request_is_not_auto_linked(self):
        self.assertIn("pending", self.oidc(subject="new", register=True).location)
        self.assertIn("pending", self.oidc(subject="new", register=True).location)
        self.assertEqual(self.client.get("/api/me").status_code, 401)
        self.login("admin")
        pending = self.client.get("/api/admin/access-requests").json
        self.assertEqual(len(pending), 1)
        path = "/api/admin/access-requests/" + pending[0]["id"] + "/approve"
        data = {"reviewed": True, "nom": "Test", "prenom": "New", "role": "admin"}
        self.assertEqual(self.client.post(path, headers=ORIGIN, json=data).status_code, 409)
        self.oidc(subject="new2", register=True, override={"email": "unique@example.invalid"})
        self.login("admin")
        approved = self.client.get("/api/admin/access-requests").json[-1]
        path = "/api/admin/access-requests/" + approved["id"] + "/approve"
        for _ in range(2):
            self.assertTrue(self.client.post(path, headers=ORIGIN, json=data).json["ok"])
        self.assertEqual(self.oidc("new2").location, "/")
        self.assertEqual(self.client.get("/api/me").json["role"], "member")

    def test_csrf_logout_and_roles(self):
        self.login("admin")
        for headers in [{}, {"Origin": "https://other.invalid"}]:
            self.assertEqual(self.client.post("/api/auth/logout", headers=headers).status_code, 403)
        self.assertTrue(self.client.post("/api/auth/logout", headers=ORIGIN).json["ok"])
        self.assertEqual(self.client.get("/api/me").status_code, 401)
        self.login()
        for method, path in [
            ("GET", "/api/admin/users"), ("POST", "/api/categories/"), ("POST", "/api/pins/"),
            ("PATCH", "/api/pins/1/stock"), ("PATCH", "/api/admin/penne-requests/1"),
            ("DELETE", "/api/pins/requests/1"), ("POST", "/api/committee"),
        ]:
            self.assertEqual(self.client.open(path, headers=ORIGIN, method=method).status_code, 403)

    def test_review_blocks_writes_but_preserves_reads_and_logout(self):
        self.login()
        self.app.config["CAP_READ_ONLY"] = True
        self.assertEqual(self.client.get("/api/pins/").status_code, 200)
        for path in ("/api/orders", "/api/auth/oidc/login", "/api/pins/"):
            self.assertEqual(self.client.post(path, headers=ORIGIN).status_code, 403)
        self.assertEqual(self.client.post("/api/auth/logout", headers=ORIGIN).status_code, 200)

    def test_missing_price_does_not_create_order(self):
        self.login()
        with patch("app.routes_admin.read_pins", return_value=[dict(id=1, title="Test", price="")]):
            response = self.client.post("/api/orders", headers=ORIGIN, json={"items": [{"id": 1}]})
        self.assertEqual(response.status_code, 409)
        self.assertEqual(self.client.get("/api/orders").json, [])

    def test_orders_quantity_stock_and_archive(self):
        self.login()
        item = {"id": 1, "title": "wrong", "quantity": 3, "price": 0.01}
        row = self.client.post("/api/orders", headers=ORIGIN, json={"items": [item]})
        self.assertEqual(row.status_code, 200)
        path = "/api/admin/orders/" + row.json["order_id"]
        self.assertEqual(self.client.get("/api/orders").json[0]["total_price"], 3.0)
        self.login("admin")
        def update(**changes):
            return self.client.patch(path, headers=ORIGIN, json=changes)
        def stock():
            return self.client.get("/api/pins/").json[0]["stock"]
        for _ in range(2):
            self.assertEqual(update(status="expédiée").status_code, 200)
            self.assertEqual(stock(), 7)
        self.assertEqual(update(items=[{"id": 1, "quantity": 25}]).status_code, 400)
        self.assertEqual(stock(), 7)
        self.assertEqual(update(items=[{"id": 1, "quantity": 2}]).status_code, 200)
        self.assertEqual(stock(), 8)
        self.assertEqual(update(status="annulée", archived=True).status_code, 200)
        self.assertEqual(stock(), 10)
        self.assertEqual(self.client.get("/api/admin/orders").json, [])
        self.assertEqual(len(self.client.get("/api/admin/orders/archived").json), 1)

    def test_member_cancellation_preserves_history_and_never_touches_stock(self):
        self.login()
        item = {"id": 1, "quantity": 2}
        row = self.client.post("/api/orders", headers=ORIGIN, json={"items": [item]})
        path = "/api/orders/" + row.json["order_id"]
        original = self.client.get("/api/orders").json[0]
        self.assertTrue(original["can_cancel"])
        stock = self.client.get("/api/pins/").json
        self.login("admin")
        self.assertEqual(self.client.post(path + "/cancel", headers=ORIGIN).status_code, 404)
        self.login()
        self.assertEqual(self.client.post(path + "/cancel").status_code, 403)
        self.app.config["CAP_READ_ONLY"] = True
        self.assertFalse(self.client.get("/api/orders").json[0]["can_cancel"])
        self.assertEqual(self.client.post(path + "/cancel", headers=ORIGIN).status_code, 403)
        self.app.config["CAP_READ_ONLY"] = False
        self.assertEqual(self.client.post(path + "/cancel", headers=ORIGIN).json["status"], "annulée")
        self.assertEqual(self.client.delete(path, headers=ORIGIN).json["status"], "annulée")
        self.assertEqual(self.client.get("/api/orders").json, [
            {**original, "status": "annulée", "can_cancel": False},
        ])
        self.assertIsInstance(stock, list)
        self.assertEqual(self.client.get("/api/pins/").json, stock)
        self.login("admin")
        self.assertEqual(self.client.get("/api/admin/orders").json[0]["status"], "annulée")

    def test_archived_pending_order_is_preserved_until_restored(self):
        self.login()
        created = self.client.post("/api/orders", headers=ORIGIN, json={"items": [{"id": 1, "quantity": 3}]})
        order_id = created.json["order_id"]
        member = "/api/orders/" + order_id
        admin = "/api/admin/orders/" + order_id
        original = self.client.get("/api/orders").json[0]
        self.assertFalse(original["archived"])
        self.assertEqual(self.client.patch(admin, headers=ORIGIN, json={"archived": True}).status_code, 403)
        self.login("admin")
        self.assertEqual(self.client.patch(admin, headers=ORIGIN, json={"archived": "false"}).status_code, 400)
        archived = self.client.patch(admin, headers=ORIGIN, json={"archived": True})
        self.assertTrue(archived.json["archived"])
        for _ in range(2):
            self.assertTrue(self.client.delete(admin, headers=ORIGIN).json["archived"])
        self.assertEqual(self.client.get("/api/admin/orders").json, [])
        self.assertEqual(self.client.get("/api/admin/orders/archived").json[0]["id"], order_id)

        self.login()
        changed = {"items": [{"title": original["items"][0]["title"], "quantity": 2}]}
        self.assertEqual(self.client.patch(member, headers=ORIGIN, json=changed).status_code, 409)
        self.assertEqual(self.client.delete(member, headers=ORIGIN).status_code, 409)
        self.assertEqual(self.client.get("/api/orders").json, [{**original, "archived": True, "can_cancel": False}])
        self.login("admin")
        for payload in [{"status": "expédiée"}, {"items": [{"id": 1, "quantity": 4}]},
                        {"archived": False, "status": "validée"}]:
            self.assertEqual(self.client.patch(admin, headers=ORIGIN, json=payload).status_code, 409)
        self.assertEqual(self.client.get("/api/pins/").json[0]["stock"], 10)
        self.app.config["CAP_READ_ONLY"] = True
        self.assertEqual(self.client.patch(admin, headers=ORIGIN, json={"archived": False}).status_code, 403)
        self.assertEqual(self.client.delete(admin, headers=ORIGIN).status_code, 403)
        self.app.config["CAP_READ_ONLY"] = False
        self.assertFalse(self.client.patch(admin, headers=ORIGIN, json={"archived": False}).json["archived"])
        self.assertEqual(self.client.get("/api/admin/orders/archived").json, [])
        self.login()
        self.assertEqual(self.client.get("/api/orders").json, [original])
        self.assertEqual(self.client.patch(member, headers=ORIGIN, json=changed).status_code, 200)
        self.assertEqual(self.client.get("/api/orders").json[0]["items"][0]["quantity"], 2)

    def test_private_uploads_and_archive(self):
        self.login()
        path = "/api/pins/requests/"
        bad = {"title": "Test", "quantity": "1", "logo": (io.BytesIO(b"invalid"), "file.jpg")}
        self.assertEqual(self.client.post(path, headers=ORIGIN, data=bad).status_code, 400)
        data = {"title": "Test", "quantity": "1", "logo": (image_file(), "file.png")}
        row = self.client.post(path, headers=ORIGIN, data=data)
        self.assertEqual(row.status_code, 201)
        logo = row.json["logoUrl"]
        response = self.client.get(logo)
        self.assertEqual(response.status_code, 200)
        response.close()
        self.client.post("/api/auth/logout", headers=ORIGIN)
        self.assertEqual(self.client.get(logo).status_code, 404)
        self.login("admin")
        self.assertEqual(self.client.patch(path+str(row.json["id"]), headers=ORIGIN, json={"archived": True}).status_code, 200)
        self.assertEqual(len(self.client.get(path+"admin?archived=true").json), 1)

    def test_mapping_dry_run_and_conflicts(self):
        with self.app.app_context():
            for user_id in ("old", "legacy"):
                db.session.add(User(id=user_id, nom="Test", prenom="Test", role=Role.ADMIN,
                                    password_hash="!", is_active=False))
            db.session.commit()
            def link(rows, apply=True):
                return reconcile(io.StringIO("user_id,issuer,subject,reviewed,privileged_reviewed\n"+rows), apply)
            first = f"old,{ISSUER},old-sub,yes,yes\n"
            self.assertTrue(link(first, False)["ok"])
            self.assertFalse(link(first+first)["ok"])
            self.assertFalse(link(first.replace(",yes,yes", ",yes,no"))["ok"])
            self.assertFalse(link(first + f"legacy,{ISSUER},member,yes,yes\n")["ok"])
            self.assertEqual(Identity.query.count(), 4)
            self.assertTrue(link(first)["applied"])
            self.assertEqual(link(first)["unchanged"], 1)
            self.assertFalse(db.session.get(User, "old").is_active)
            self.assertEqual(db.session.get(User, "old").role, Role.ADMIN)

    def test_validation_bootstrap_and_legacy_import(self):
        self.assertEqual(self.client.get("/api/health").status_code, 200)
        self.assertEqual(self.client.get("/api/ready").status_code, 200)
        with self.app.app_context():
            docs = {d.name: d.data for d in Document.query.all()}
            bootstrap()
            self.assertEqual(len(docs), Document.query.count())
            for key, data in docs.items():
                (self.directory/(key+".json")).write_text(json.dumps(data))
            Document.query.delete()
            db.session.commit()
            bootstrap(import_legacy=True, dry_run=True)
            self.assertEqual(Document.query.count(), 0)
            bootstrap(import_legacy=True)
            self.assertEqual(docs, {d.name: d.data for d in Document.query.all()})
            (self.directory/"pins.json").write_text("[]")
            with self.assertRaises(RuntimeError):
                bootstrap(import_legacy=True)
            self.assertEqual(docs, {d.name: d.data for d in Document.query.all()})

    def test_penne_tracking_and_committee(self):
        self.login()
        payload = {"couleur": "bleu", "liseré": "rouge", "broderie": "CAP", "tourDeTete": "60"}
        row = self.client.post("/api/penne-requests/", headers=ORIGIN, json=payload)
        self.assertEqual(row.status_code, 201)
        path = "/api/penne-requests/" + str(row.json["id"])
        self.assertEqual(self.client.patch(path, headers=ORIGIN, json={"broderie": "Test"}).status_code, 200)
        self.login("admin")
        self.assertEqual(self.client.get("/api/penne-requests/").json, [])
        self.assertEqual(self.client.get("/api/admin/penne-requests/").json[0]["broderie"], "Test")
        self.assertEqual(self.client.patch(path.replace("/api/", "/api/admin/"), headers=ORIGIN, json={"status": "traitée"}).status_code, 200)
        committee = {"committee": ["Test CAP"], "helpers": []}
        self.assertEqual(self.client.put("/api/committee", headers=ORIGIN, json=committee).json, committee)
        self.login()
        self.assertEqual(self.client.patch(path, headers=ORIGIN, json=payload).status_code, 403)

    def test_pins_catalogue_categories(self):
        self.login("admin")
        category = {"name": "Essais"}
        self.assertEqual(self.client.post("/api/categories/", headers=ORIGIN, json=category).status_code, 201)
        payload = {"title": "Logo", "description": "Exemple", "category": "Essais", "price": "2.50",
                   "stock": "6", "image": (image_file(), "fixture.png")}
        pin = self.client.post("/api/pins/", headers=ORIGIN, data=payload)
        self.assertEqual(pin.status_code, 201)
        path = "/api/pins/" + str(pin.json["id"])
        self.assertEqual(self.client.patch(path+"/stock", headers=ORIGIN, json={"stock": 7}).json["stock"], 7)
        self.assertEqual(self.client.put(path, headers=ORIGIN, data={"price": "2.65"}).json["price"], "2.65")
        self.assertEqual(self.client.delete("/api/categories/Essais", headers=ORIGIN).status_code, 200)
        self.assertEqual(self.client.get("/api/pins/").json[-1]["category"], "Autre")
        self.assertEqual(self.client.delete(path, headers=ORIGIN).status_code, 200)
        self.assertEqual(self.client.get(pin.json["imageUrl"]).status_code, 404)

    def test_card_listing_and_mobile_verification(self):
        self.assertEqual(self.client.get("/api/memberships").status_code, 401)
        self.assertEqual(self.client.get("/api/qr/2026.png").status_code, 401)
        self.login("admin")
        for year in (2025, 2026):
            response = self.client.put("/api/admin/users/member/annees", headers=ORIGIN,
                                       json={"annee": year, "annee_code": "A-12"})
            self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get("/api/memberships").json, [])
        self.assertEqual(self.client.get("/api/qr/2026.png").status_code, 404)
        with self.app.app_context():
            db.session.get(User, "member").nom = "Test <CAP>"
            db.session.commit()

        self.app.config["CAP_READ_ONLY"] = True
        self.login()
        cards = self.client.get("/api/memberships")
        self.assertEqual(cards.json, [{"annee": year, "annee_code": "A-12"} for year in (2026, 2025)])
        self.assertIn("no-store", cards.headers["Cache-Control"])
        with patch("app.routes_memberships.qrcode.make", wraps=qrcode.make) as qr:
            image = self.client.get("/api/qr/2026.png")
        self.assertEqual(image.mimetype, "image/png")
        self.assertIn("no-store", image.headers["Cache-Control"])
        url = urlsplit(qr.call_args.args[0])
        self.assertEqual(url._replace(query="").geturl(), BASE + "/verify")
        self.client.post("/api/auth/logout", headers=ORIGIN)
        page = self.client.get("/verify?" + url.query)
        self.assertEqual(page.status_code, 200)
        html = page.get_data(as_text=True)
        for part in ('name="viewport"', "Carte valide", "2026-2027", "A-12", "Test &lt;CAP&gt;"):
            self.assertIn(part, html)
        self.assertNotIn(url.query, html)
        self.assertIn("no-store", page.headers["Cache-Control"])
        self.assertEqual(page.headers["Referrer-Policy"], "no-referrer")
        self.assertTrue(self.client.get("/api/verify?" + url.query).json["valid"])
        with self.app.app_context():
            db.session.get(User, "member").is_active = False
            db.session.commit()
        self.assertFalse(self.client.get("/api/verify?" + url.query).json["valid"])
        for query in ("", "token=invalid", url.query):
            invalid = self.client.get("/verify?" + query)
            self.assertEqual(invalid.status_code, 400)
            self.assertIn("Carte invalide", invalid.get_data(as_text=True))
            self.assertNotIn("A-12", invalid.get_data(as_text=True))
            self.assertNotIn("Test &lt;CAP&gt;", invalid.get_data(as_text=True))

    def test_membership_and_disabling_preserve_history(self):
        self.login("admin")
        response = self.client.put(
            "/api/admin/users/member/annees", headers=ORIGIN,
            json={"annee": "2026-2027", "annee_code": "A-12"},
        )
        self.assertEqual(response.status_code, 200)
        self.login("member")
        self.assertEqual(self.client.get("/api/qr/2026.png").mimetype, "image/png")
        self.client.post("/api/orders", headers=ORIGIN, json={"items": [{"id": 1}]})
        self.login("admin")
        self.assertTrue(self.client.delete("/api/admin/users/member", headers=ORIGIN).json["disabled"])
        self.login("member")
        self.assertEqual(self.client.get("/api/me").status_code, 401)
        with self.app.app_context():
            self.assertEqual(Order.query.filter_by(user_id="member").count(), 1)
            self.assertEqual(Membership.query.filter_by(user_id="member").count(), 1)

    def test_reject_incomplete_legacy_uploads(self):
        with self.app.app_context():
            docs = {d.name: d.data for d in Document.query.all()}
            docs["pins"][0]["imageUrl"] = "/uploads/absent.png"
            for key, data in docs.items():
                (self.directory/(key+".json")).write_text(json.dumps(data))
            Document.query.delete()
            db.session.commit()
            with self.assertRaises(ValueError):
                bootstrap(import_legacy=True, dry_run=True)
            self.assertEqual(Document.query.count(), 0)
