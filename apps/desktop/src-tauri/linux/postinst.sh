#!/bin/sh
set -e
sandbox=/usr/lib/wizardchat/chrome-sandbox
if [ -f "$sandbox" ]; then
  chown root:root "$sandbox"
  chmod 4755 "$sandbox"
fi
