from flask import Blueprint, jsonify, request
from flask_login import login_required, current_user
from . import storage

from .models import Role, db

bp_committee = Blueprint("committee", __name__)

@bp_committee.get("/api/committee")
def get_committee():
    return jsonify(storage.read("committee"))


@bp_committee.route("/api/committee", methods=["PUT", "POST"])
@login_required
def update_committee():
    if current_user.role != Role.ADMIN:
        return jsonify({"error": "Forbidden"}), 403

    payload = request.get_json(silent=True) or {}
    committee = payload.get("committee", [])
    helpers = payload.get("helpers", [])

    if not isinstance(committee, list) or not all(isinstance(name, str) for name in committee):
        return jsonify({"error": "committee must be an array of strings"}), 400
    if not isinstance(helpers, list) or not all(isinstance(name, str) for name in helpers):
        return jsonify({"error": "helpers must be an array of strings"}), 400

    cleaned_committee = [name.strip() for name in committee if name and name.strip()]
    cleaned_helpers = [name.strip() for name in helpers if name and name.strip()]

    data = {"committee": cleaned_committee, "helpers": cleaned_helpers}
    storage.save("committee", data)
    db.session.commit()
    return jsonify(data)
