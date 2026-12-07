#!/bin/sh
set -e

ipa=target/testflight/WizardChat.ipa
apple="$CI_PROJECT_DIR/.apple"
mkdir -p "$apple"
printf '%s' "$APPLE_API_KEY_P8" | base64 --decode > "$apple/AuthKey_$APPLE_API_KEY.p8"
export API_PRIVATE_KEYS_DIR="$apple"

if xcrun altool --upload-package "$ipa" --api-key "$APPLE_API_KEY" --api-issuer "$APPLE_API_ISSUER" \
  > "$apple/upload.log" 2>&1; then
  cat "$apple/upload.log"
  echo "Uploaded $RELEASE_VERSION to TestFlight"
else
  cat "$apple/upload.log"
  if grep -qE "Redundant Binary Upload|bundle version must be higher than the previously uploaded" "$apple/upload.log"; then
    echo "$RELEASE_VERSION is already on TestFlight, nothing to upload"
  else
    exit 1
  fi
fi
rm -rf "$apple"
