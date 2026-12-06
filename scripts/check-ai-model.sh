#!/bin/bash
# Fails if the Gemini model differs between ai-model.txt (source of truth), Android, iOS and the README,
# or if a retired/stray gemini-* model string appears in native code. Run: npm run check:ai-model
cd "$(dirname "$0")/.." || exit 1
want=$(tr -d '[:space:]' < ai-model.txt)
fail=0
and=$(grep -oE 'MODEL_NAME = "[^"]+"' android/app/src/main/java/app/groundwork/field/FieldNoteSummary.java | cut -d'"' -f2)
ios=$(grep -oE 'modelName = "[^"]+"' ios/App/App/FieldNoteSummary.swift | cut -d'"' -f2)
[ "$and" = "$want" ] || { echo "Android model '$and' != '$want'"; fail=1; }
[ "$ios" = "$want" ] || { echo "iOS model '$ios' != '$want'"; fail=1; }
stray=$(grep -rnoE 'gemini-[0-9][A-Za-z0-9._-]*' android/app/src ios/App/App README.md 2>/dev/null | grep -v "gemini-3.1-flash-lite" | grep -vF ":$want")
[ -z "$stray" ] || { echo "Stray model strings:"; echo "$stray"; fail=1; }
aiproj=armstrong-property-care-ai
grep -q "AI_PROJECT_ID = \"$aiproj\"" android/app/src/main/java/app/groundwork/field/FieldNoteSummary.java || { echo "Android AI project is not $aiproj"; fail=1; }
grep -q "<string>$aiproj</string>" ios/App/App/Firebase/GoogleService-Info-AI.plist || { echo "iOS AI plist project is not $aiproj"; fail=1; }
grep -q "projectId: '$aiproj'" ~/Developer/groundwork/src/cloud/firebase.ts 2>/dev/null || echo "(web repo not found here; skipped web AI project check)"
grep -q "$want" README.md || { echo "README does not mention $want"; fail=1; }
[ $fail = 0 ] && echo "AI model OK: $want"
exit $fail
