"""Create the CAP schema once. Never reset a deployment or overwrite its data."""
import argparse
import json
from pathlib import Path

from flask import current_app
from PIL import Image, ImageDraw
from sqlalchemy import inspect

from . import create_app
from .models import Document, Membership, Order, OrderItem, User, db
from .storage import uploads

DOCUMENTS = ("pins", "categories", "committee", "penne_requests", "pins_requests")
LEGACY = (User, Membership, Order, OrderItem)


def verify_legacy_schema():
    inspector = inspect(db.engine)
    tables = set(inspector.get_table_names())
    expected = {model.__tablename__ for model in LEGACY}
    if not tables & expected:
        return False
    for model in LEGACY:
        name = model.__tablename__
        if name not in tables:
            raise RuntimeError(f"Table attendue absente : {name}")
        actual = {column["name"] for column in inspector.get_columns(name)}
        missing = set(model.__table__.columns.keys()) - actual
        if missing:
            raise RuntimeError(f"Colonnes absentes dans {name} : {sorted(missing)}")
    return True


def legacy_documents(directory):
    docs = {}
    for name in DOCUMENTS:
        path = directory / (name + ".json")
        if path.is_symlink():
            raise ValueError(f"{name} doit être un fichier normal")
        data = json.loads(path.read_text(encoding="utf-8"))
        if name == "committee":
            if not isinstance(data, dict) or not all(isinstance(data.get(key), list) for key in ("committee", "helpers")):
                raise ValueError("Format du comité invalide")
        elif not isinstance(data, list):
            raise ValueError(f"Format incorrect pour {name}")
        docs[name] = data
    for name in ("pins", "penne_requests", "pins_requests"):
        ids = set()
        for row in docs[name]:
            if not isinstance(row["id"], int) or row["id"] in ids:
                raise ValueError(f"Identifiant dupliqué ou invalide dans {name}")
            ids.add(row["id"])
            if name != "pins" and db.session.get(User, row["user_id"]) is None:
                raise ValueError(f"Profil absent dans {name}")
            image_url = row.get("imageUrl" if name == "pins" else "logoUrl")
            if image_url:
                file = uploads() / Path(image_url).name
                if image_url != "/uploads/" + file.name or file.is_symlink() or not file.is_file():
                    raise ValueError(f"Image absente ou non locale dans {name}")
    return docs


def demo_documents():
    file = uploads() / "catalogue-test.png"
    if not file.exists():
        image = Image.new("RGB", (480, 360), "#f2f5fc")
        draw = ImageDraw.Draw(image)
        draw.ellipse((118, 58, 362, 302), fill="#15386a", outline="#eabf54", width=10)
        draw.text((240, 178), "CAP", anchor="mm", fill="white", font_size=64)
        draw.text((240, 230), "TEST", anchor="mm", fill="#eabf54", font_size=20)
        with file.open("xb") as output:
            image.save(output, "PNG")
    return {
        "pins": [{
            "id": 1, "title": "Pin de démonstration", "price": "1.00", "stock": 10,
            "description": "Exemple pour les essais de commande.",
            "category": "Autre", "imageUrl": "/uploads/" + file.name,
        }],
        "categories": ["Autre"], "committee": {"committee": [], "helpers": []},
        "penne_requests": [], "pins_requests": [],
    }


def bootstrap(import_legacy=False, dry_run=False):
    directory = Path(current_app.config["DATA_DIR"])
    legacy_db = verify_legacy_schema()
    if inspect(db.engine).has_table(Document.__tablename__):
        saved = {d.name: d.data for d in db.session.scalars(db.select(Document))}
        if saved:
            if set(saved) != set(DOCUMENTS) or not uploads().is_dir():
                raise RuntimeError("État partiel, contrôler la restauration PostgreSQL et le volume.")
            if import_legacy and saved != legacy_documents(directory):
                raise RuntimeError("Cible différente de la source, import interrompu.")
            return "Catalogue déjà initialisé."
    if import_legacy:
        if not legacy_db:
            raise RuntimeError("Restaurer la base historique avant les documents.")
        data = legacy_documents(directory)
    elif legacy_db or any(directory.glob("*.json")) or not current_app.config["CAP_VALIDATION"]:
        raise RuntimeError("Données existantes ou mode production. Utiliser --import-legacy.")
    if dry_run:
        return "Contrôles préalables réussis, aucune écriture."
    if not import_legacy:
        uploads().mkdir(parents=True, exist_ok=True)
        data = demo_documents()
    db.create_all()
    for name, value in data.items():
        db.session.add(Document(name=name, data=value))
    db.session.commit()
    return "Schéma et catalogue initialisés."


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--import-legacy", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    with create_app().app_context():
        print(bootstrap(args.import_legacy, args.dry_run))
