# For build.sh and tests/run.sh. Where only the command line tools are chosen, Apple's programs know nothing of iOS though Xcode is there.
# packages/command/needs.blood looks the same way.
if [ -z "${DEVELOPER_DIR:-}" ] && ! xcrun --sdk iphonesimulator --show-sdk-path >/dev/null 2>&1 && [ -d /Applications/Xcode.app/Contents/Developer ]; then
  export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
fi
