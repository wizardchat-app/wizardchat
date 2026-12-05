#!/bin/sh
set -e
package="$SRCROOT/../../package.json"
version=$(plutil -extract version raw -o - "$package")
build=$(plutil -extract buildNumber raw -o - "$package" 2>/dev/null || true)
if [ -z "$build" ]; then
  major=${version%%.*}
  rest=${version#*.}
  minor=${rest%%.*}
  patch=${rest#*.}
  build=$((major * 1000000 + minor * 10000 + patch * 100))
fi
plutil -replace CFBundleShortVersionString -string "$version" "$TARGET_BUILD_DIR/$INFOPLIST_PATH"
plutil -replace CFBundleVersion -string "$build" "$TARGET_BUILD_DIR/$INFOPLIST_PATH"
