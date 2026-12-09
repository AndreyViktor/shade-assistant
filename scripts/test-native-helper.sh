#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ "$(uname -s)" != "Darwin" ]; then
  echo 'Native helper process tests require macOS and Xcode 26.' >&2
  exit 1
fi
hotkey_test=$(mktemp "${TMPDIR:-/tmp}/meeting-copilot-hotkey.XXXXXX")
trap 'rm -f "$hotkey_test"' EXIT HUP INT TERM
xcrun clang -fblocks -Wall -Wextra -Werror \
  -I native/macos/Sources/MeetingCopilotHotkey/include \
  tests/manual/t028HotkeyGateTest.c -framework Carbon -framework CoreGraphics -o "$hotkey_test"
"$hotkey_test"
echo 'HOTKEY_SYNTHETIC_GATE_OK'
sh scripts/build-native-helper-app.sh
MEETING_COPILOT_HELPER="$PWD/native/macos/.build/MeetingCopilotTranscriber.app/Contents/MacOS/MeetingCopilotTranscriber" \
  node_modules/.bin/vitest run tests/integration/nativeHelper.test.ts
