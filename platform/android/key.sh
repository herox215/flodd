#!/bin/sh
# Prints the file with the key that signs the apps of this computer, and makes it when it is missing. Android updates an app only with the
# same key, so all folders share one. OLD is where a folder had its own before; the first one that is found is taken over.
#   platform/android/key.sh [OLD]
set -eu
folder=${ANDROID_USER_HOME:-$HOME/.android}; key=$folder/flodd.keystore
if [ ! -f "$key" ]; then
  mkdir -p "$folder"
  new=$folder/flodd-$$.keystore
  trap 'rm -f "$new"' EXIT
  if [ -f "${1:-}" ]; then cp "$1" "$new"; else
    keytool -genkeypair -keystore "$new" -storetype PKCS12 -storepass android -alias debug -dname CN=debug -keyalg EC -groupname secp256r1 -validity 10000 >&2
  fi
  chmod 600 "$new"
  # Another build may have been faster, and then its key counts.
  ln "$new" "$key" 2>/dev/null || [ -f "$key" ]
fi
echo "$key"
