import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 310_000)
    return f"{salt.hex()}:{digest.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt_hex, digest_hex = stored_hash.split(":", 1)
        actual = hashlib.pbkdf2_hmac(
            "sha256", password.encode(), bytes.fromhex(salt_hex), 310_000
        )
        return hmac.compare_digest(actual.hex(), digest_hex)
    except (ValueError, TypeError):
        return False


def new_session_token() -> str:
    return secrets.token_urlsafe(32)


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def valid_password(password: str) -> bool:
    return (
        len(password) >= 12
        and any(char.islower() for char in password)
        and any(char.isupper() for char in password)
        and any(char.isdigit() for char in password)
        and any(not char.isalnum() for char in password)
    )


def new_totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def verify_totp(secret: str, code: str, now: float | None = None) -> bool:
    try:
        key = base64.b32decode(secret + "=" * (-len(secret) % 8), casefold=True)
        timestamp = int((time.time() if now is None else now) // 30)
        for offset in (-1, 0, 1):
            message = struct.pack(">Q", timestamp + offset)
            digest = hmac.new(key, message, hashlib.sha1).digest()
            index = digest[-1] & 0x0F
            number = (struct.unpack(">I", digest[index:index + 4])[0] & 0x7FFFFFFF) % 1_000_000
            if hmac.compare_digest(f"{number:06d}", code):
                return True
        return False
    except (ValueError, TypeError):
        return False


def totp_uri(secret: str, username: str) -> str:
    account = quote(f"Flight Hours Ledger:{username}")
    return f"otpauth://totp/{account}?secret={secret}&issuer=Flight%20Hours%20Ledger"
