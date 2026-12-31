"""Transactional catalogue and private, persistent uploads."""
from copy import deepcopy
from pathlib import Path
from uuid import uuid4

from flask import abort, current_app, request, send_from_directory
from flask_login import current_user
from PIL import Image, UnidentifiedImageError

from .models import Document, Role, db


def read(name):
    query = db.select(Document).filter_by(name=name)
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        # Serialize read/modify/write across all Gunicorn workers.
        query = query.with_for_update()
    doc = db.session.execute(query).scalar_one()
    return deepcopy(doc.data)


def save(name, value):
    doc = db.session.get_one(Document, name)
    doc.data = value


def uploads():
    return Path(current_app.config["DATA_DIR"]) / "uploads"


def save_image(file):
    try:
        with Image.open(file.stream, formats=["PNG", "JPEG", "WEBP", "GIF"]) as image:
            if image.width * image.height > 32_000_000:
                abort(413)
            suffix = image.format.lower()
            image.verify()
    except (OSError, ValueError, UnidentifiedImageError, Image.DecompressionBombError):
        abort(400, description="Image PNG, JPEG, WebP ou GIF requise.")
    file.stream.seek(0)
    name = f"{uuid4().hex}.{suffix}"
    with (uploads() / name).open("xb") as destination:
        file.save(destination)
    return "/uploads/" + name


def get_upload(name):
    # A custom pin logo is only visible to the requesting user and CAP admins.
    path = uploads() / name
    if name != Path(name).name or path.is_symlink() or not path.is_file():
        abort(404)
    url = "/uploads/" + name
    if not any(item.get("imageUrl") == url for item in read("pins")):
        if not current_user.is_authenticated or not any(
            item.get("logoUrl") == url and (
                current_user.role == Role.ADMIN or item.get("user_id") == current_user.id
            )
            for item in read("pins_requests")
        ):
            abort(404)
    # Existing uploads may include files other than raster images.
    inline = path.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp", ".gif"}
    response = send_from_directory(uploads(), name, as_attachment=not inline)
    response.headers["Content-Security-Policy"] = "default-src 'none'; sandbox"
    return response
