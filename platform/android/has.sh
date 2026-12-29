#!/bin/sh
# Writes Has.java: has.sh USE... with the uses of packages/flodd/device.blood and database.blood that the app has, and `swipe`.
echo "package dev.flodd;"
echo "/** What the app uses of the device, and whether it asks for `swipe_back`. R8 leaves out the rest. */"
echo "final class Has {"
for use in SHARE FILE PHOTO NOTE REMINDER PLACE EXACT SCAN NOW DATABASE SWIPE; do
  case " $(echo "$*" | tr a-z A-Z) " in *" $use "*) has=true ;; *) has=false ;; esac
  echo "    static final boolean $use = $has;"
done
echo "}"
