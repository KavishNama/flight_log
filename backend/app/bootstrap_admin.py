from getpass import getpass

from sqlalchemy import select

from .database import Base, SessionLocal, engine
from .models import User
from .security import hash_password, valid_password


def main():
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        if db.scalar(select(User).where(User.is_admin.is_(True))):
            raise SystemExit("An administrator already exists. Refusing to create another.")
        username = input("Admin username: ").strip().lower()
        if len(username) < 3 or len(username) > 40:
            raise SystemExit("Username must be 3-40 characters.")
        password = getpass("Admin password (12+ chars, upper/lower/number/symbol): ")
        if not valid_password(password):
            raise SystemExit("Password does not meet the required complexity.")
        confirmation = getpass("Confirm password: ")
        if password != confirmation:
            raise SystemExit("Passwords do not match.")
        if db.scalar(select(User).where(User.username == username)):
            raise SystemExit("That username is already in use.")
        db.add(User(username=username, password_hash=hash_password(password), is_admin=True))
        db.commit()
        print(f"Administrator '{username}' created in the local database.")


if __name__ == "__main__":
    main()
