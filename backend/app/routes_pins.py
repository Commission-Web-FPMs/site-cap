import time
from decimal import Decimal, InvalidOperation

from flask import Blueprint, abort, request, jsonify

from . import storage
from .models import db

bp_pins = Blueprint("pins", __name__, url_prefix="/api/pins")


def read_pins():
    return storage.read("pins")


def save_pins(pins):
    storage.save("pins", pins)


def integer(value, minimum=0):
    try:
        if isinstance(value, bool) or isinstance(value, float) and not value.is_integer():
            raise ValueError
        value = int(value)
        if value < minimum or value > 2_147_483_647:
            raise ValueError
        return value
    except (ValueError, TypeError, OverflowError):
        abort(400, description="Quantité invalide.")


def pin_fields(pin):
    for name in ("title", "description", "category"):
        raw = request.form.get(name, pin.get(name, "")).strip()
        if not raw:
            abort(400, description="Champ manquant.")
        pin[name] = raw
    try:
        price = Decimal(request.form.get("price", pin.get("price", "")))
        if not price.is_finite() or not 0 <= price <= 1_000_000 or price != price.quantize(Decimal("0.01")):
            raise ValueError
    except (InvalidOperation, ValueError):
        abort(400, description="Prix invalide.")
    pin["price"] = f"{price:.2f}"
    pin["stock"] = integer(request.form.get("stock", pin.get("stock", 0)))
    if request.files.get("image"):
        pin["imageUrl"] = storage.save_image(request.files["image"])
    elif not pin.get("imageUrl"):
        abort(400, description="Image requise.")


@bp_pins.get("/")
def get_pins():
    return jsonify(read_pins())


@bp_pins.post("/")
def add_pin():
    pins = read_pins()
    pin = {
        "id": max(int(time.time()), max((p["id"] for p in pins), default=0) + 1),
        "category": "Autre",
    }
    pin_fields(pin)
    pins.append(pin)
    save_pins(pins)
    db.session.commit()
    return jsonify(pin), 201


@bp_pins.route("/<int:pin_id>", methods=["PUT", "DELETE"])
@bp_pins.patch("/<int:pin_id>/stock")
def update_pin(pin_id):
    pins = read_pins()
    pin = next((p for p in pins if p["id"] == pin_id), None)
    if not pin:
        return jsonify(error="Pin introuvable."), 404
    if request.method == "DELETE":
        pins.remove(pin)
        # Keep original assets for restoration. Unreferenced files are not served.
        result = {"success": True, "deleted_id": pin_id}
    elif request.method == "PATCH":
        pin["stock"] = integer(request.get_json().get("stock"))
        result = {"success": True, "id": pin_id, "stock": pin["stock"]}
    else:
        pin_fields(pin)
        result = pin
    save_pins(pins)
    db.session.commit()
    return jsonify(result)
