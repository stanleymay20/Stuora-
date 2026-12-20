#!/usr/bin/env python3
"""Accepts exactly one kind of address: stuora-staging through Supabase's session pooler or directly.

Reads the connection string from standard input and writes a private PostgreSQL service file.
  staging-connection.py <service file> [<CA certificate>]
Every part is parsed and compared as a whole; nothing is searched for inside the text. Error
messages name the wrong part, never its value, because the value may be a password.
"""
import os
import re
import sys
from urllib.parse import parse_qsl, unquote, urlsplit

PROJECT = "uptjcspizukpjcoayhtn"  # stuora-staging. Not configurable on purpose.
REGION = "eu-central-1"


def check(text):
    """Returns the settings for libpq, or raises ValueError with a safe message."""
    text = text.strip()
    if not text:
        raise ValueError("no connection string was entered")
    if any(ord(c) < 33 or ord(c) == 127 for c in text):
        raise ValueError("the connection string contains spaces or control characters")
    if "[YOUR-PASSWORD]" in text:
        raise ValueError("replace [YOUR-PASSWORD] with the database password")
    if not re.match(r"^postgres(ql)?://", text):
        raise ValueError("it must start with postgresql://")
    if "#" in text:
        raise ValueError("write # in the password as %23")
    try:
        url = urlsplit(text)
        port = url.port
    except ValueError:
        raise ValueError("the address cannot be read; special characters in the password must be percent-encoded") from None
    userinfo, _, hostport = url.netloc.rpartition("@")
    if not userinfo or "@" in userinfo or "/" in userinfo:
        raise ValueError("user and password cannot be read; write @ and / in the password as %40 and %2F")
    host = hostport.rsplit(":", 1)[0]
    user, password = unquote(url.username or ""), unquote(url.password or "")
    if re.fullmatch(r"aws-[0-9]{1,2}-" + re.escape(REGION) + r"\.pooler\.supabase\.com", host):
        expected_user = "postgres." + PROJECT
    elif host == "db." + PROJECT + ".supabase.co":
        expected_user = "postgres"
    else:
        raise ValueError("the host is not the staging project's session pooler or database")
    if port != 5432:
        raise ValueError("the port must be 5432 (session pooler), not the transaction pooler or an empty port")
    if user != expected_user:
        raise ValueError("the user does not belong to the staging project")
    if not password or any(ord(c) < 32 or ord(c) == 127 for c in password) or password != password.strip():
        raise ValueError("the password is empty or contains unusable characters")
    if url.path != "/postgres":
        raise ValueError("the database must be postgres")
    sslmode = "require"
    for key, value in parse_qsl(url.query, keep_blank_values=True, strict_parsing=bool(url.query)):
        # Any other setting could redirect the connection (host, hostaddr, port, user, service, options ...).
        if key != "sslmode" or value not in ("require", "verify-ca", "verify-full") or url.query.count("=") != 1:
            raise ValueError("only one extra setting is allowed: sslmode=require, verify-ca or verify-full")
        sslmode = value
    return {"host": host, "port": "5432", "user": user, "password": password, "dbname": "postgres", "sslmode": sslmode,
            "application_name": "gismate-backup", "connect_timeout": "20"}


def main(argv):
    try:
        settings = check(sys.stdin.read())
    except ValueError as err:
        print(f"refused: {err}; nothing was done", file=sys.stderr)
        return 2
    if len(argv) > 2:
        settings.update(sslmode="verify-full", sslrootcert=os.path.abspath(argv[2]))
    elif settings["sslmode"] != "require":
        print("refused: verify modes need Supabase's certificate as STAGING_CA_FILE; nothing was done", file=sys.stderr)
        return 2
    fd = os.open(argv[1], os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as out:
        out.write("[gismate]\n" + "".join(f"{k}={v}\n" for k, v in settings.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
