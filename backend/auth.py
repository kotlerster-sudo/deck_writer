import os
import secrets
from datetime import datetime, timedelta

REVIEWER_PASSWORD = os.getenv("REVIEWER_PASSWORD", "")

_tokens: dict[str, datetime] = {}


def generate_token(password: str) -> str | None:
    if not REVIEWER_PASSWORD or password != REVIEWER_PASSWORD:
        return None
    token = secrets.token_hex(32)
    _tokens[token] = datetime.utcnow() + timedelta(hours=24)
    return token


def validate_token(token: str) -> bool:
    if token not in _tokens:
        return False
    if datetime.utcnow() > _tokens[token]:
        del _tokens[token]
        return False
    return True


def invalidate_token(token: str) -> None:
    _tokens.pop(token, None)
