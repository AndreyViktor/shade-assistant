#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ "$(uname -s)" != Darwin ]; then
  echo 'Local packaging requires macOS.' >&2
  exit 1
fi
npm run build:native-helper
npm run build
mkdir -p .release
stage=$(mktemp -d "$PWD/.release/t034.XXXXXX")
trap 'rm -rf "$stage"' EXIT HUP INT TERM
app="$stage/Meeting Copilot.app"
/usr/bin/ditto node_modules/electron/dist/Electron.app "$app"
resources="$app/Contents/Resources"
rm -f "$resources/default_app.asar"
mkdir -p "$resources/app" "$resources/native"
cp -R dist "$resources/app/dist"
node -e 'const p=require("./package.json"); require("fs").writeFileSync(process.argv[1], JSON.stringify({name:p.name, version:p.version, main:p.main}))' "$resources/app/package.json"
/usr/bin/ditto native/macos/.build/MeetingCopilotTranscriber.app "$resources/native/MeetingCopilotTranscriber.app"
plist="$app/Contents/Info.plist"
mv "$app/Contents/MacOS/Electron" "$app/Contents/MacOS/Meeting Copilot"
/usr/libexec/PlistBuddy -c 'Set :CFBundleExecutable Meeting Copilot' "$plist"
/usr/libexec/PlistBuddy -c 'Set :CFBundleIdentifier local.meetingcopilot.app' "$plist"
/usr/libexec/PlistBuddy -c 'Set :CFBundleName Meeting Copilot' "$plist"
/usr/libexec/PlistBuddy -c 'Set :CFBundleDisplayName Meeting Copilot' "$plist" 2>/dev/null || /usr/libexec/PlistBuddy -c 'Add :CFBundleDisplayName string Meeting Copilot' "$plist"
/usr/libexec/PlistBuddy -c 'Set :LSMinimumSystemVersion 26.0' "$plist"
/usr/libexec/PlistBuddy -c 'Set :NSMicrophoneUsageDescription Transcrever localmente o áudio do microfone durante uma sessão autorizada.' "$plist"
/usr/libexec/PlistBuddy -c 'Set :NSAudioCaptureUsageDescription Transcrever localmente o áudio do sistema durante uma sessão autorizada.' "$plist"
/usr/libexec/PlistBuddy -c 'Add :NSScreenCaptureUsageDescription string Acessar áudio do sistema e capturar janela somente por ação autorizada.' "$plist"
/usr/libexec/PlistBuddy -c 'Add :NSSpeechRecognitionUsageDescription string Transcrever áudio localmente usando o reconhecimento de fala da Apple.' "$plist"
for key in NSCameraUsageDescription NSBluetoothAlwaysUsageDescription NSBluetoothPeripheralUsageDescription; do
  /usr/libexec/PlistBuddy -c "Delete :$key" "$plist"
done
/usr/bin/plutil -lint "$plist"
# Electron's npm archive is not a signed distribution. Sign nested code from
# the inside out for local testing; this is not a Developer ID release.
frameworks="$app/Contents/Frameworks"
for library in "$frameworks/Electron Framework.framework/Versions/A/Libraries/"*.dylib; do
  /usr/bin/codesign --force --sign - --timestamp=none "$library"
done
for framework in "$frameworks/"*.framework; do
  /usr/bin/codesign --force --sign - --timestamp=none "$framework"
done
for helper in "$frameworks/"*.app; do
  /usr/bin/codesign --force --sign - --timestamp=none "$helper"
done
/usr/bin/codesign --force --sign - --identifier local.meetingcopilot.app --timestamp=none "$app"
/usr/bin/codesign --verify --strict --deep --verbose=2 "$app"
# Avoid overwriting a previous artifact; the printed path is the output.
trap - EXIT HUP INT TERM
echo "LOCAL_PACKAGE=$app"
