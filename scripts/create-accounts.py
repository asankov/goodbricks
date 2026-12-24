"""Register the two requested accounts via Goodbricks, then revoke the signup sessions."""
import getpass
import http.client
import json
import sys
import warnings
from urllib.parse import urlsplit

USERS = ("a.sankova", "v.sankova")


def register(site, username):
    conn = http.client.HTTPSConnection(site.netloc, timeout=20)
    try:
        conn.request("GET", "/api/profiles/" + username)
        response = conn.getresponse()
        data = json.loads(response.read())
        if response.status == 200 and data.get("username") == username:
            print(f"@{username} already exists. Skipped without changing it.")
            return
        if response.status != 404 or data.get("error") != "Builder not found.":
            sys.exit("Unexpected profile response. Check the URL and deploy dotted username support first.")

        password = getpass.getpass(f"New password for @{username} (12–128 characters): ")
        if not 12 <= len(password.encode("utf-16-le")) // 2 <= 128:
            sys.exit("Invalid password length. Run again to retry.")
        if password != getpass.getpass("Confirm password: "):
            sys.exit("Passwords differ. Run again to retry.")

        headers = {"Content-Type": "application/json"}
        conn.request("POST", "/api/register", json.dumps(dict(username=username, password=password)), headers)
        response = conn.getresponse()
        result = json.loads(response.read())
        if response.status != 200 or not result.get("accountId"):
            sys.exit(f"Registration failed for @{username} (HTTP {response.status}).")
        print(f"Created {site.geturl().rstrip('/')}/@{username}")
        cookie = response.getheader("Set-Cookie", "").split(";", 1)[0]
        if not cookie:
            sys.exit("No signup cookie received. Could not revoke the session.")
        conn.request("POST", "/api/logout", "{}", {**headers, "Cookie": cookie})
        response = conn.getresponse()
        response.read()
        if response.status != 200:
            sys.exit("Account created, but signup session cleanup failed.")
    finally:
        conn.close()


if __name__ == "__main__":
    warnings.simplefilter("error", getpass.GetPassWarning)
    site = urlsplit(sys.argv[1] if len(sys.argv) == 2 else input("Production HTTPS URL: ").strip())
    if (site.scheme != "https" or not site.hostname or site.username is not None
            or site.path not in ("", "/") or site.query or site.fragment):
        sys.exit("Enter the HTTPS site origin without a path or credentials.")
    print(f"Registering accounts on https://{site.netloc}")
    try:
        for name in USERS:
            register(site, name)
    except (OSError, http.client.HTTPException, ValueError, getpass.GetPassWarning) as exc:
        sys.exit(f"Stopped ({type(exc).__name__}). Check the site and retry from a terminal.")
