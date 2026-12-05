#!/bin/sh
set -e

test -n "$FDROID_KEYSTORE_BASE64" && test -n "$FDROID_KEYSTORE_PASSWORD"
REPO_URL="${FDROID_REPO_URL:-$CI_PAGES_URL/repo}"
APP=org.wizardchat.android
KEEP="${FDROID_KEEP:-3}"

rm -rf fdroid
mkdir -p fdroid/repo "fdroid/metadata/$APP/en-US/phoneScreenshots"
sed "s|REPO_URL|$REPO_URL|" packaging/fdroid/config.yml > fdroid/config.yml
chmod 600 fdroid/config.yml
cp packaging/fdroid/$APP.yml fdroid/metadata/
cp apps/android/fastlane/metadata/android/en-US/images/phoneScreenshots/*.png "fdroid/metadata/$APP/en-US/phoneScreenshots/"
cp apps/desktop/src-tauri/icons/icon.png "fdroid/metadata/$APP/en-US/icon.png"
mkdir -p fdroid/repo/icons
cp apps/desktop/src-tauri/icons/icon.png fdroid/repo/icons/icon.png
echo "$FDROID_KEYSTORE_BASE64" | base64 -d > fdroid/keystore.p12

python3 - "$KEEP" <<'PY'
import json, os, sys, urllib.request
keep = int(sys.argv[1]) - 1
api, project, tag = os.environ['CI_API_V4_URL'], os.environ['CI_PROJECT_ID'], os.environ['RELEASE_TAG']
registry = f"{api}/projects/{project}/packages/generic/wizardchat-desktop"
current = f"WizardChat_{os.environ['RELEASE_VERSION']}_arm64_foss.apk"
urllib.request.urlretrieve(f"{registry}/{os.environ['PROMOTE_TAG']}/{current}", f"fdroid/repo/{current}")
print(f"added {current}")
with urllib.request.urlopen(f"{api}/projects/{project}/releases?per_page=50") as response:
    tags = [r['tag_name'] for r in json.load(response)]
older = [t for t in tags if t != tag and '-' not in t]
for old in older:
    if keep <= 0:
        break
    name = f"WizardChat_{old.lstrip('v')}_arm64_foss.apk"
    try:
        urllib.request.urlretrieve(f"{registry}/{old}/{name}", f"fdroid/repo/{name}")
        print(f"added {name}")
        keep -= 1
    except Exception as error:
        print(f"skipped {old}: {error}")
PY

(cd fdroid && . /etc/profile.d/bsenv.sh && "$fdroidserver/fdroid" update --use-date-from-apk)
rm fdroid/keystore.p12

rm -rf public
mkdir -p public
mv fdroid/repo public/repo
