#!/bin/sh
set -e

if [ "$CI_COMMIT_BRANCH" != "$CI_DEFAULT_BRANCH" ]; then
  echo "ERROR: releases are made from $CI_DEFAULT_BRANCH, not $CI_COMMIT_BRANCH."
  exit 1
fi
HEAD=$(git ls-remote origin "refs/heads/$CI_DEFAULT_BRANCH" | cut -f1)
if [ "$HEAD" != "$CI_COMMIT_SHA" ]; then
  echo "ERROR: $CI_COMMIT_SHORT_SHA isn't the latest commit on $CI_DEFAULT_BRANCH. Run the pipeline again on $CI_DEFAULT_BRANCH."
  exit 1
fi

VERSION=$(node -p "require('./package.json').version")
if ! echo "$VERSION" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$'; then
  echo "ERROR: the version in package.json must look like 26.12.4, without a suffix. Got: $VERSION"
  exit 1
fi
TAGS=$(git ls-remote --tags --refs origin | sed 's|.*refs/tags/||')
if echo "$TAGS" | grep -qFx "v$VERSION"; then
  echo "ERROR: v$VERSION is already released. Bump the version in package.json to the one you're working on first."
  exit 1
fi
PATTERN=$(echo "$VERSION" | sed 's/\./\\./g')
LAST=$(echo "$TAGS" | sed -n "s/^v${PATTERN}-next\.\([0-9][0-9]*\)$/\1/p" | sort -n | tail -n 1)

PROMOTE_TAG=
case "$RELEASE_KIND" in
  next)
    NEXT=$((${LAST:-0} + 1))
    if [ "$NEXT" -gt 99 ]; then
      echo "ERROR: $VERSION already has 99 next releases. Bump the version in package.json."
      exit 1
    fi
    TAG="v$VERSION-next.$NEXT"
    ;;
  stable)
    if [ -z "$LAST" ]; then
      echo "ERROR: there's no next release of $VERSION to promote. Release a next first."
      exit 1
    fi
    NEXT=$LAST
    PROMOTE_TAG="v$VERSION-next.$NEXT"
    NEXT_SHA=$(git ls-remote --tags origin | awk -v tag="refs/tags/$PROMOTE_TAG" \
      '$2 == tag { sha = $1 } $2 == tag "^{}" { peeled = $1 } END { print peeled ? peeled : sha }')
    if [ "$NEXT_SHA" != "$CI_COMMIT_SHA" ]; then
      echo "ERROR: the newest next, $PROMOTE_TAG, isn't on the latest commit of $CI_DEFAULT_BRANCH. Release a next of this commit first, then promote it."
      exit 1
    fi
    TAG="v$VERSION"
    ;;
  *)
    echo "ERROR: unknown release kind: $RELEASE_KIND"
    exit 1
    ;;
esac

BUILD=$(echo "$VERSION" | awk -F. -v n="$NEXT" '{ print $1 * 1000000 + $2 * 10000 + $3 * 100 + n }')
printf 'RELEASE_TAG=%s\nRELEASE_VERSION=%s\nRELEASE_BUILD=%s\nPROMOTE_TAG=%s\n' \
  "$TAG" "$VERSION" "$BUILD" "$PROMOTE_TAG" > release.env
if [ -n "$PROMOTE_TAG" ]; then
  echo "=== Promoting $PROMOTE_TAG (build $BUILD) to $TAG ==="
else
  echo "=== Releasing $TAG (build $BUILD) ==="
fi
