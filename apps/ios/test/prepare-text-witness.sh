#!/bin/sh
# Build only a simulator test host. The caller supplies a fresh private output
# directory, the staged native project/resources and a resolved package cache.
set -eu
umask 077
if [ "$#" -ne 3 ]; then
  echo 'usage: sh prepare-text-witness.sh STAGED_IOS_ROOT RESOLVED_PACKAGES NEW_OUTPUT' >&2
  exit 2
fi
ios_root=$(cd "$1" && pwd -P)
packages=$(cd "$2" && pwd -P)
mkdir -m 700 "$3"
output=$(cd "$3" && pwd -P)
test_files=$(cd "$(dirname "$0")" && pwd -P)
mkdir -p "$output/apps/ios/native"
cp -R "$ios_root/ios" "$output/apps/ios/"
cp -R "$ios_root/native/Package.swift" "$ios_root/native/Sources" "$ios_root/native/Tests" "$output/apps/ios/native/"
cp -R "$packages" "$output/Packages"
project="$output/apps/ios/ios/App"
test -f "$project/App/public/index.html"
test -f "$project/App/config.xml"
cp "$test_files/text-witness-host.swift" "$project/CapApp-SPM/Sources/CapApp-SPM/TextWitnessHost.swift"
cp "$test_files/text-witness-page.js" "$project/App/public/witness.js"
python3 - "$project/App" <<'PY'
from pathlib import Path
import sys
app=Path(sys.argv[1])
for name,old,new in [
 ('AppDelegate.swift','        NativeReminderNotifications.shared.start()','        TextWitnessHost.seed()\n        NativeReminderNotifications.shared.start()'),
 ('SceneDelegate.swift','        window?.makeKeyAndVisible()','        window?.makeKeyAndVisible()\n        if let root=window?.rootViewController?.view {TextWitnessHost.observe(root)}')
]:
 p=app/name
 src=p.read_text()
 assert src.count(old)==1
 p.write_text(src.replace(old,new))
PY
xcodebuild -project "$project/Lifestream.xcodeproj" -scheme Lifestream -configuration Debug \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$output/DerivedData" \
  -clonedSourcePackagesDirPath "$output/Packages" -disableAutomaticPackageResolution \
  -onlyUsePackageVersionsFromResolvedFile -skipPackageUpdates CODE_SIGNING_ALLOWED=NO \
  COMPILER_INDEX_STORE_ENABLE=NO build > "$output/compile.log" 2>&1
printf '%s\n' "$output/DerivedData/Build/Products/Debug-iphonesimulator/Lifestream.app"
