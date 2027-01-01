from flask import Blueprint, current_app, request, jsonify
from flask_login import login_required, current_user
from collections import Counter
from decimal import Decimal, InvalidOperation
from sqlalchemy.orm import joinedload
from zoneinfo import ZoneInfo
from datetime import timezone
from .models import db, User, Role, Identity, Order, OrderItem
from .routes_pins import read_pins, save_pins, integer

bp_admin = Blueprint("admin", __name__)
bp_orders = Blueprint("orders", __name__)
bp_admin_orders = Blueprint("admin_orders", __name__)


BRUSSELS_TZ = ZoneInfo("Europe/Brussels")


def to_brussels_iso(dt):
    if not dt:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(BRUSSELS_TZ).isoformat()


def is_admin():
    return current_user.is_authenticated and current_user.role == Role.ADMIN

@bp_admin.before_request
@login_required
def require_admin():
    if not is_admin():
        return jsonify({"error": "Forbidden"}), 403

# -------------------- Users --------------------
@bp_admin.get("/api/admin/users")
def users_collection():
    # GET: liste tous les users
    users = User.query.options(joinedload(User.memberships)).order_by(User.nom.asc(), User.prenom.asc()).all()
    result = []
    for u in users:
        cartes = {str(m.annee): m.annee_code for m in (u.memberships or [])}
        result.append({
            "id": u.id,
            "is_active": bool(u.is_active),
            "nom": u.nom,
            "prenom": u.prenom,
            "identifiant": u.member_id or u.email,
            "role": u.role.value if u.role else None,
            "cartes": cartes,
        })
    return jsonify(result)

@bp_admin.route("/api/admin/users/<user_id>/role", methods=["PUT"])
@login_required
def set_user_role(user_id):
    target = db.session.get(User, user_id)
    if not target:
        return jsonify({"error": "Utilisateur introuvable"}), 404

    data = request.get_json() or {}
    role_str = str(data.get("role", "")).lower().strip()
    allowed = {"member": Role.MEMBER, "admin": Role.ADMIN, "verifier": Role.VERIFIER, "en attente": Role.ATTENTE}
    if role_str not in allowed:
        return jsonify({"error": "Rôle invalide"}), 400

    if target.id == current_user.id and role_str != "admin":
        return jsonify({"error": "Impossible de rétrograder votre propre compte."}), 400

    target.role = allowed[role_str]
    db.session.commit()
    return jsonify({"ok": True, "id": target.id, "role": role_str})

@bp_admin.route("/api/admin/users/<user_id>", methods=["PUT"])
@login_required
def update_user(user_id):
    target = db.session.get(User, user_id)
    if not target:
        return jsonify({"error": "Utilisateur introuvable"}), 404

    data = request.get_json() or {}
    nom = (data.get("nom") or "").strip()
    prenom = (data.get("prenom") or "").strip()
    identifiant = (data.get("identifiant") or "").strip()

    if nom:
        target.nom = nom
    if prenom:
        target.prenom = prenom

    if identifiant:
        if identifiant.isdigit() and len(identifiant) == 6:
            target.member_id = identifiant
        else:
            target.email = identifiant.lower()

    db.session.commit()
    return jsonify({"ok": True})

@bp_admin.route("/api/admin/users/<user_id>", methods=["DELETE"])
@login_required
def delete_user(user_id):
    if not is_admin():
        return jsonify({"error": "Forbidden"}), 403

    target = db.session.get(User, user_id)
    if not target:
        return jsonify({"error": "Utilisateur introuvable"}), 404

    if target.id == current_user.id:
        return jsonify({"error": "Impossible de supprimer votre propre compte."}), 400

    # Preserve the UUID, memberships, orders and identity mapping.
    target.is_active = False
    db.session.commit()
    return jsonify(ok=True, disabled=True)


@bp_admin.get("/api/admin/access-requests")
def access_requests():
    pending = Identity.query.filter_by(user_id=None).order_by(Identity.requested_at)
    return jsonify([
        {"id": row.id, "display_name": row.display_name, "contact": row.contact}
        for row in pending
    ])


@bp_admin.post("/api/admin/access-requests/<request_id>/approve")
def approve_request(request_id):
    """Only approve a *new* member. Existing identities require verified import."""
    from flask import current_app
    from sqlalchemy.exc import IntegrityError

    row = db.session.get(Identity, request_id, with_for_update=True)
    if not row or row.issuer != current_app.config["OIDC_ISSUER"]:
        return jsonify(error="Demande introuvable."), 404
    if row.user_id:
        return jsonify(ok=True)
    data = request.get_json()
    nom = str(data.get("nom") or "").strip()
    prenom = str(data.get("prenom") or "").strip()
    if not nom or not prenom or data.get("reviewed") is not True:
        return jsonify(error="Vérifier la demande et les anciens comptes."), 400
    contact = (row.contact or "").strip().lower()
    if not contact or User.query.filter(db.func.lower(User.email) == contact).first():
        return jsonify(error="Rapprochement manuel requis."), 409
    # The placeholder cannot be used to log in. Passwords stay in Authentik.
    user = User(nom=nom, prenom=prenom, email=contact, role=Role.MEMBER,
                password_hash="!", is_active=True)
    try:
        db.session.add(user)
        db.session.flush()
        row.user_id = user.id
        row.contact = row.display_name = None
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return jsonify(error="Rapprochement manuel requis."), 409
    return jsonify(ok=True)

# -------------------- Orders (admin) --------------------
def _serialize_orders(orders):
    pins = read_pins()  # récupère tous les pins avec leur stock
    pin_map = {str(p.get("id")): p for p in pins}
    data = []
    for o in orders:
        items = []
        for i in o.items:
            pin = pin_map.get(str(i.pin_id))
            items.append({
                "title": i.title,
                "price": i.price,
                "quantity": i.quantity,
                "pin_id": i.pin_id,
                "currentStock": int(pin.get("stock", 0)) if pin else 0
            })
        total_price = round(sum(float(it["price"]) * int(it["quantity"]) for it in items), 2)
        data.append({
            "id": o.id,
            "user_id": o.user_id,
            "user_nom": o.user.nom,
            "user_prenom": o.user.prenom,
            "status": o.status,
            "created_at": to_brussels_iso(o.created_at),
            "items": items,
            "total_price": total_price,
            "archived": bool(o.archived),
        })

    return data


@bp_admin_orders.route("/api/admin/orders", methods=["GET"])
@login_required
def list_orders():
    if not is_admin():
        return jsonify({"error": "Unauthorized"}), 403

    orders = (
        Order.query.filter_by(archived=False)
        .order_by(Order.created_at.desc())
        .all()
    )

    return jsonify(_serialize_orders(orders))


@bp_admin_orders.route("/api/admin/orders/archived", methods=["GET"])
@login_required
def list_archived_orders():
    if not is_admin():
        return jsonify({"error": "Unauthorized"}), 403

    orders = (
        Order.query.filter_by(archived=True)
        .order_by(Order.created_at.desc())
        .all()
    )

    return jsonify(_serialize_orders(orders))


@bp_admin_orders.route("/api/admin/orders/<order_id>", methods=["PATCH"])
@login_required
def update_order_status(order_id):
    if not is_admin():
        return jsonify({"error": "Unauthorized"}), 403

    order = db.session.get(Order, order_id, with_for_update=True)
    if not order:
        return jsonify({"error": "Commande introuvable"}), 404

    data = request.get_json()
    if not isinstance(data, dict):
        return jsonify(error="Mise à jour invalide."), 400
    wants_status_update = "status" in data
    wants_archive_update = "archived" in data
    if wants_archive_update and not isinstance(data["archived"], bool):
        return jsonify(error="État d’archivage invalide."), 400
    # A stale editor must not overwrite an archive, even during restoration.
    if order.archived and (wants_status_update or "items" in data):
        return jsonify(error="Restaure la commande avant de la modifier."), 409
    items_payload = data.get("items")
    wants_items_update = isinstance(items_payload, list)

    if not wants_status_update and not wants_archive_update and not wants_items_update:
        return jsonify({"error": "Aucune mise à jour demandée"}), 400

    def shipped():
        quantities = Counter()
        if order.status == "expédiée":
            for item in order.items:
                quantities[str(item.pin_id)] += item.quantity
        return quantities

    before = shipped()
    if wants_status_update:
        if data["status"] not in ("en attente", "validée", "expédiée", "annulée"):
            return jsonify(error="Statut invalide."), 400
        order.status = data["status"]

    if wants_items_update:
        if not items_payload:
            return jsonify({"error": "Aucune ligne de commande fournie"}), 400

        for it in items_payload:
            try:
                pin_id = str(it.get("pin_id") or it.get("id"))
                quantity = integer(it.get("quantity"))
            except (TypeError, ValueError):
                return jsonify({"error": "Article invalide"}), 400

            if not pin_id:
                return jsonify({"error": "pin_id manquant pour un article"}), 400
            if quantity < 0:
                return jsonify({"error": "Quantité invalide"}), 400

            order_item = next((i for i in order.items if str(i.pin_id) == pin_id), None)
            if not order_item:
                return jsonify({"error": f"Article introuvable dans la commande (id {pin_id})"}), 404

            if quantity == 0:
                order.items.remove(order_item)
            else:
                order_item.quantity = quantity

        if not order.items:
            return jsonify({"error": "Une commande doit contenir au moins un article"}), 400

    # Lock the order first and the catalogue second. Commit both updates together.
    after = shipped()
    pins = read_pins()
    pin_map_response = {str(p["id"]): p for p in pins}
    for key in before.keys() | after.keys():
        delta = before[key] - after[key]
        if not delta:
            continue
        pin = pin_map_response.get(key)
        if pin is None:
            return jsonify(error="Article introuvable."), 404
        stock = int(pin.get("stock", 0))
        if stock + delta < 0:
            return jsonify(
                error=f"Stock insuffisant pour {pin['title']}",
                available=stock+before[key], requested=after[key],
            ), 400
        pin["stock"] = stock + delta
    save_pins(pins)
    if wants_archive_update:
        order.archived = data["archived"]
    db.session.commit()

    items = []
    for i in order.items:
        pin = pin_map_response.get(str(i.pin_id))
        items.append({
            "title": i.title,
            "price": i.price,
            "quantity": i.quantity,
            "pin_id": i.pin_id,
            "currentStock": int(pin.get("stock", 0)) if pin else 0
        })

    total_price = round(
        sum(float(it["price"]) * int(it["quantity"]) for it in items),
        2,
    )

    return jsonify({
        "ok": True,
        "id": order.id,
        "status": order.status,
        "items": items,
        "archived": order.archived,
        "total_price": total_price,
    })




@bp_admin_orders.route("/api/admin/orders/<order_id>", methods=["DELETE"])
@login_required
def delete_order(order_id):
    if not is_admin():
        return jsonify({"error": "Unauthorized"}), 403

    order = db.session.get(Order, order_id, with_for_update=True)
    if not order:
        return jsonify({"error": "Commande introuvable"}), 404

    # Preserve the non-destructive behaviour of older administration clients.
    order.archived = True
    db.session.commit()
    return jsonify(ok=True, archived=True)

# -------------------- Orders (user) --------------------
@bp_orders.route("/api/orders", methods=["POST"])
@login_required
def create_order():
    data = request.get_json()
    items = data.get("items") if isinstance(data, dict) else None
    if not isinstance(items, list) or not items:
        return jsonify({"error": "Le panier est vide"}), 400

    pins_snapshot = read_pins()
    pin_map = {p.get("id"): p for p in pins_snapshot}

    sanitized_items = []
    for it in items:
        if not isinstance(it, dict):
            return jsonify(error="Article invalide"), 400
        try:
            pin_id = integer(it.get("id"))
            quantity = integer(it.get("quantity", 1), minimum=1)

        except (TypeError, ValueError):
            return jsonify({"error": "Article invalide"}), 400

        if quantity <= 0:
            return jsonify({"error": "Quantité invalide"}), 400

        pin = pin_map.get(pin_id)
        if not pin:
            return jsonify({"error": f"Article introuvable (id {pin_id})"}), 404

        # As on the VM, availability is checked on shipment, not reservation.
        try:
            price = Decimal(str(pin.get("price", "")))
            if not price.is_finite() or not 0 <= price <= 1_000_000 or price != price.quantize(Decimal("0.01")):
                raise ValueError()
        except (InvalidOperation, ValueError):
            return jsonify(error="Prix à confirmer auprès du comité CAP."), 409
        sanitized_items.append((str(pin_id), pin["title"], float(price), quantity))

    order = Order(user_id=current_user.id)
    db.session.add(order)
    db.session.flush()

    for pin_id, title, price, quantity in sanitized_items:
        order_item = OrderItem(
            order_id=order.id,
            pin_id=pin_id,
            title=title,
            price=price,
            quantity=quantity
        )
        db.session.add(order_item)

    db.session.commit()
    return jsonify({"ok": True, "order_id": order.id})

@bp_orders.route("/api/orders", methods=["GET"])
@login_required
def list_user_orders():
    orders = Order.query.filter_by(user_id=current_user.id).order_by(Order.created_at.desc()).all()
    data = []
    for o in orders:
        total_price = round(sum((item.price or 0) * (item.quantity or 0) for item in o.items), 2)
        data.append({
            "id": o.id,
            "status": o.status,
            "archived": o.archived,
            "can_cancel": not current_app.config["CAP_READ_ONLY"] and not o.archived and o.status == "en attente",
            "created_at": to_brussels_iso(o.created_at),
            "items": [{"title": i.title, "price": i.price, "quantity": i.quantity} for i in o.items],
            "total_price": total_price
        })
    return jsonify(data)

# The old DELETE route remains compatible with existing clients.
@bp_orders.post("/api/orders/<order_id>/cancel")
@bp_orders.route("/api/orders/<order_id>", methods=["DELETE"])
@login_required
def cancel_user_order(order_id):
    order = db.session.get(Order, order_id, with_for_update=True)
    if not order or order.user_id != current_user.id:
        return jsonify({"error": "Commande introuvable"}), 404

    if order.archived:
        return jsonify(error="Cette commande est archivée."), 409
    if order.status == "annulée":
        return jsonify(ok=True, status=order.status)
    if order.status != "en attente":
        return jsonify(error="Seule une commande en attente peut être annulée."), 409

    order.status = "annulée"
    db.session.commit()
    return jsonify(ok=True, status=order.status)

# --- PATCH modifier commande ---

@bp_orders.route("/api/orders/<order_id>", methods=["PATCH"])
@login_required
def update_user_order(order_id):
    order = db.session.get(Order, order_id, with_for_update=True)
    if not order or order.user_id != current_user.id:
        return jsonify({"error": "Commande introuvable"}), 404

    if order.archived:
        return jsonify(error="Cette commande est archivée."), 409
    if order.status != "en attente":
        return jsonify({"error": "Impossible de modifier une commande validée"}), 400

    data = request.get_json()
    items = data.get("items", [])
    for it in items:
        order_item = next((i for i in order.items if i.title == it["title"]), None)
        if order_item:
            order_item.quantity = integer(it.get("quantity", order_item.quantity), minimum=1)

    db.session.commit()
    return jsonify({"ok": True})
