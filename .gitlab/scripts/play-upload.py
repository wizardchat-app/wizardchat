import base64
import json
import os
import sys

from google.auth.transport.requests import AuthorizedSession
from google.oauth2 import service_account

PACKAGE = "org.wizardchat.android"
API = f"https://androidpublisher.googleapis.com/androidpublisher/v3/applications/{PACKAGE}"
UPLOAD_API = f"https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/{PACKAGE}"
RELEASE_NOTES = [{"language": "en-US", "text": "Bug fixes and stability improvements"}]


def main():
    name = os.environ["RELEASE_TAG"].removeprefix("v")
    code = int(os.environ["RELEASE_BUILD"])
    track = os.environ["PLAY_TRACK"]
    status = os.environ.get("PLAY_RELEASE_STATUS", "completed")
    promote_from = os.environ.get("PLAY_PROMOTE_FROM")
    info = json.loads(base64.b64decode(os.environ["PLAY_SERVICE_ACCOUNT_JSON_BASE64"]))
    credentials = service_account.Credentials.from_service_account_info(
        info, scopes=["https://www.googleapis.com/auth/androidpublisher"]
    )
    session = AuthorizedSession(credentials)

    def call(method, url, **kwargs):
        response = session.request(method, url, timeout=900, **kwargs)
        if not response.ok:
            sys.exit(f"ERROR: {method} {url} -> {response.status_code}\n{response.text}")
        return response.json()

    def track_codes(name, statuses=None):
        releases = call("GET", f"{API}/edits/{edit}/tracks/{name}").get("releases", [])
        return {
            int(code)
            for release in releases
            if statuses is None or release.get("status") in statuses
            for code in release.get("versionCodes", [])
        }

    edit = call("POST", f"{API}/edits", json={})["id"]
    if promote_from:
        if code not in track_codes(promote_from):
            session.delete(f"{API}/edits/{edit}", timeout=60)
            sys.exit(f"ERROR: version code {code} isn't on the {promote_from} track")
        if code in track_codes(track, {"completed", "inProgress", "halted"}):
            session.delete(f"{API}/edits/{edit}", timeout=60)
            print(f"Version code {code} is already on the {track} track, nothing to do")
            return
    else:
        uploaded = {int(b["versionCode"]) for b in call("GET", f"{API}/edits/{edit}/bundles").get("bundles", [])}
        if code in uploaded:
            session.delete(f"{API}/edits/{edit}", timeout=60)
            print(f"Version code {code} ({name}) is already on Google Play, nothing to upload")
            return
        with open(sys.argv[1], "rb") as bundle:
            uploaded_code = call(
                "POST",
                f"{UPLOAD_API}/edits/{edit}/bundles?uploadType=media",
                data=bundle,
                headers={"Content-Type": "application/octet-stream"},
            )["versionCode"]
        if int(uploaded_code) != code:
            session.delete(f"{API}/edits/{edit}", timeout=60)
            sys.exit(f"ERROR: the bundle has version code {uploaded_code}, expected {code}")
        print(f"Uploaded {name} as version code {code}")
    release = {"name": name, "versionCodes": [str(code)], "status": status, "releaseNotes": RELEASE_NOTES}
    fraction = os.environ.get("PLAY_USER_FRACTION")
    if fraction and status == "completed":
        release.update(status="inProgress", userFraction=float(fraction))
    call("PUT", f"{API}/edits/{edit}/tracks/{track}", json={"track": track, "releases": [release]})
    call("POST", f"{API}/edits/{edit}:commit")
    print(f"Released {name} (version code {code}) on the {track} track ({release['status']})")

main()
