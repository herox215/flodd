#!/bin/sh
# Writes Has.java: has.sh USE... with what `flodd tool parts` says of the app, and `swipe` and `link`.
echo "package dev.flodd;"
echo "/** What the app uses of the device, and whether it asks for swipe_back. R8 leaves out the rest. */"
echo "final class Has {"
for use in SHARE FILE PHOTO NOTE REMINDER PLACE EXACT SCAN NOW DATABASE SWIPE PICK CLIP BUZZ AWAKE SOUND SOCKET KEYS BACK ONLINE VIEW SECRET PROVE ENTER RECORD STREAM LINK TALK FULL FETCH TIMER KEEP OPEN TEXTS PICTURES; do
  case " $(echo "$*" | tr a-z A-Z) " in *" $use "*) has=true ;; *) has=false ;; esac
  echo "    static final boolean $use = $has;"
done
# What a link to the app begins with, from its flodd.json.
echo "    static final String[] LINKS = {$(for one in ${LINKS:-}; do printf '"%s", ' "$one"; done)};"
echo "}"
