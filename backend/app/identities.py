"""Bind reviewed Authentik identities to historical CAP users. Read CSV from stdin."""
import argparse
import csv
import json
import sys
from collections import Counter

from flask import current_app
from sqlalchemy.exc import IntegrityError

from . import create_app
from .models import Identity, Role, User, db

FIELDS = ["user_id", "issuer", "subject", "reviewed", "privileged_reviewed"]


def reconcile(stream, apply=False):
    reader = csv.DictReader(stream)
    if reader.fieldnames != FIELDS:
        raise ValueError("En-tête attendu : " + ",".join(FIELDS))
    issuer = current_app.config["OIDC_ISSUER"]
    users = {u.id: u for u in db.session.scalars(db.select(User))}
    links = db.session.execute(db.select(Identity)).scalars().all()
    by_sub = {(item.issuer, item.subject): item for item in links}
    by_user = {item.user_id: item for item in links if item.user_id}
    counts = Counter(total_users=len(users), already_linked=len(by_user), conflicts=0, new_links=0)
    subjects, local_ids, changes = set(), set(), []
    for row in reader:
        key, sub = row["user_id"], row["subject"]
        if (
            None in row or not key or key not in users or not sub or len(sub) > 255
            or row["issuer"] != issuer or sub in subjects or key in local_ids
        ):
            counts["conflicts"] += 1
            continue
        subjects.add(sub)
        local_ids.add(key)
        user = users[key]
        submitted = by_sub.get((issuer, sub))
        if (key in by_user and by_user[key] is not submitted) or (
            submitted and submitted.user_id not in {None, key}
        ):
            counts["conflicts"] += 1
        elif submitted and submitted.user_id == key:
            counts["unchanged"] += 1
        elif row["reviewed"] != "yes" or (
            user.role in {Role.ADMIN, Role.VERIFIER} and row["privileged_reviewed"] != "yes"
        ):
            counts["review_required"] += 1
        else:
            counts["new_links"] += 1
            changes.append((key, sub, submitted))

    counts["unmapped_users"] = len(users) - len(by_user)
    valid = not (counts["conflicts"] or counts["review_required"])
    if apply and valid:
        try:
            for key, sub, submitted in changes:
                if submitted:
                    # Only consume a still-pending record. An approval or another
                    # import after the snapshot must abort the complete batch.
                    changed = Identity.query.filter_by(id=submitted.id, user_id=None).update(
                        {"user_id": key, "display_name": None, "contact": None}
                    )
                    if changed != 1:
                        raise ValueError("Conflit de rapprochement, lot annulé.")
                else:
                    db.session.add(Identity(issuer=issuer, subject=sub, user_id=key))
            db.session.commit()
            counts["unmapped_users"] -= len(changes)
        except (IntegrityError, ValueError):
            db.session.rollback()
            counts["conflicts"] += 1
            valid = False
    return {"ok": valid, "applied": apply and valid, **counts}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Après validation du lot uniquement.")
    args = parser.parse_args()
    with create_app().app_context():
        report = reconcile(sys.stdin, apply=args.apply)
        print(json.dumps(report, sort_keys=True))
        sys.exit(0 if report["ok"] else 1)
