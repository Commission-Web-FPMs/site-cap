from flask import Blueprint, request, jsonify
from . import storage
from .models import db
from .routes_pins import read_pins, save_pins


def read_categories():
    return storage.read("categories")


def save_categories(categories):
    storage.save("categories", categories)
    db.session.commit()


def normalize_category(name: str) -> str:
    if not name:
        return "Autre"
    return name.strip()  # tu peux ajouter .capitalize() ou .title() si tu veux homogénéiser la casse


bp_categories = Blueprint("categories", __name__, url_prefix="/api/categories")

@bp_categories.get("/")
def get_categories():
    return jsonify(read_categories())

@bp_categories.post("/")
def add_category():
    name = request.json.get("name")
    if not name:
        return jsonify({"error": "Missing name"}), 400

    name = normalize_category(name)  # 🔑 normalisation

    categories = read_categories()
    if name in categories:
        return jsonify({"error": "Category already exists"}), 400

    categories.append(name)
    save_categories(categories)
    return jsonify({"success": True, "category": name}), 201


@bp_categories.delete("/<name>")
def delete_category(name):
    from urllib.parse import unquote
    name = normalize_category(unquote(name))  # 🔑 normalisation

    if name == "Autre":
        return jsonify({"error": "Cannot delete default category"}), 400

    categories = read_categories()
    if name not in categories:
        return jsonify({"error": "Category not found"}), 404

    # Réaffecter les pins existants à "Autre"
    pins = read_pins()
    for pin in pins:
        if normalize_category(pin.get("category")) == name:
            pin["category"] = "Autre"
    save_pins(pins)

    categories = [c for c in categories if c != name]
    save_categories(categories)
    return jsonify({"success": True, "deleted": name})
