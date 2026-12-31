from flask import Blueprint, request, jsonify
from flask_login import login_required, current_user
import time
from . import storage
from .routes_pins import integer
from .models import Role, db


bp_requests = Blueprint("pins_requests", __name__, url_prefix="/api/pins/requests")


def read_requests():
    return storage.read("pins_requests")


def save_requests(requests):
    storage.save("pins_requests", requests)
    db.session.commit()


@bp_requests.get("/")
@login_required
def get_requests():
    """Lister les demandes de pins de l'utilisateur connecté"""
    requests = read_requests()
    user_requests = [r for r in requests if r.get("user_id") == current_user.id]
    return jsonify(user_requests)


@bp_requests.get("/admin")
@login_required
def get_all_requests_admin():
    if getattr(current_user, "role", None) != Role.ADMIN:
        return jsonify({"error": "Non autorisé"}), 403
    wants_archived = str(request.args.get("archived", "false")).lower() == "true"
    requests = read_requests()
    return jsonify([
        r for r in requests
        if bool(r.get("archived", False)) == wants_archived
    ])



@bp_requests.post("/")
@login_required
def add_request():
    title = request.form.get("title")
    quantity = request.form.get("quantity")
    notes = request.form.get("notes", "")
    logo = request.files.get("logo")

    if not title or not quantity or not logo:
        return jsonify({"error": "Missing fields"}), 400

    quantity = integer(quantity, minimum=1)
    logo_url = storage.save_image(logo)
    requests = read_requests()
    new_request = {
        "id": max(int(time.time()), max((r["id"] for r in requests), default=0) + 1),
        "user_id": current_user.id,   # ✅ associer au user
        "user_nom": current_user.nom,
        "user_prenom": current_user.prenom,
        "title": title,
        "quantity": quantity,
        "notes": notes,
        "logoUrl": logo_url,
        "status": "en attente",
        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "archived": False,
    }
    requests.append(new_request)
    save_requests(requests)

    return jsonify(new_request), 201


@bp_requests.patch("/<int:req_id>")
@login_required
def update_request(req_id):
    """Modifier le statut ou l'archivage d’une demande"""
    requests = read_requests()
    req = next((r for r in requests if r["id"] == req_id), None)
    if not req:
        return jsonify({"error": "Request not found"}), 404

    data = request.get_json(silent=True) or {}
    wants_status = "status" in data
    wants_archive = "archived" in data
    if not wants_status and not wants_archive:
        return jsonify({"error": "Missing update data"}), 400

    if req.get("user_id") != current_user.id and getattr(current_user, "role", None) != Role.ADMIN:
        return jsonify({"error": "Non autorisé"}), 403

    if wants_status:
        status = data.get("status")
        allowed = {"en attente", "validée", "refusée", "expédiée"}
        if status not in allowed:
            return jsonify({"error": "Statut invalide"}), 400
        req["status"] = status

    if wants_archive:
        if getattr(current_user, "role", None) != Role.ADMIN:
            return jsonify({"error": "Archivage réservé aux admins"}), 403
        req["archived"] = bool(data.get("archived"))

    save_requests(requests)
    return jsonify(req)


@bp_requests.delete("/<int:req_id>")
@login_required
def delete_request(req_id):
    """Supprimer une demande"""
    requests = read_requests()
    req = next((r for r in requests if r["id"] == req_id), None)
    if not req:
        return jsonify({"error": "Request not found"}), 404

    requests = [r for r in requests if r["id"] != req_id]
    save_requests(requests)

    return jsonify({"success": True, "deleted_id": req_id})
