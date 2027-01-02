#!/bin/sh
# Writes Has.java: has.sh USE... with what `flodd tool parts` says of the app, and `swipe`, `edges`, `fill` and `link`.
# CODE holds the classes for w.call, each with its package.
echo "package dev.flodd;"
echo "/** What the app uses of the device, and whether it asks for swipe_back. R8 leaves out the rest. */"
echo "final class Has {"
for use in SHARE FILE PHOTO NOTE REMINDER PLACE EXACT SCAN NOW DATABASE SWIPE EDGES PICK CLIP BUZZ AWAKE SOUND SOCKET KEYS BACK ONLINE HELD RUMBLE ASSET COMPUTE VIEW FILM OWN SECRET PROVE ENTER RECORD STREAM LINK TALK FULL CALL PUSH FETCH TIMER KEEP OPEN TEXTS PICTURES SVG FILL SETS TABLES STATES ACTIONS CONTRAST LINGER; do
  case " $(echo "$*" | tr a-z A-Z) " in *" $use "*) has=true ;; *) has=false ;; esac
  echo "    static final boolean $use = $has;"
done
# What a link to the app begins with, from its flodd.json.
echo "    static final String[] LINKS = {$(for one in ${LINKS:-}; do printf '"%s", ' "$one"; done)};"
echo "    /** The code for w.call by the name of its class, or null. */"
echo "    static Native code(String name) {"
if [ -n "${CODE:-}" ]; then
  echo "        switch (name) {"
  for one in $CODE; do echo "            case \"${one##*.}\": return new $one();"; done
  echo "        }"
fi
echo "        return null;"
echo "    }"
echo "}"
