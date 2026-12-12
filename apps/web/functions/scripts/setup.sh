#!/bin/bash
# One-time setup and deploy for Landscape Logics' Cloud Functions in the data project. Run from apps/web/functions on a
# machine where `gcloud auth login` and `firebase login` are done with an Owner of the project:
#   bash scripts/setup.sh
# Safe to run again: steps that already happened are skipped. App Check stays in monitoring mode
# (ENFORCE_APP_CHECK=false); no existing key is changed or deleted. The Maps key is never printed.
set -euo pipefail
PROJECT=landscape-logics
SA=landscape-logics-functions
SA_EMAIL="$SA@$PROJECT.iam.gserviceaccount.com"
KEY_NAME="Landscape Logics capture (handed out by mapsKey)"
cd "$(dirname "$0")/.."
# Use an installed Firebase CLI, or run it through npx (no global install needed).
if command -v firebase >/dev/null 2>&1; then FIREBASE=(firebase); else FIREBASE=(npx -y firebase-tools@latest); fi
command -v gcloud >/dev/null 2>&1 || { echo "gcloud isn't installed. Install it with: curl https://sdk.cloud.google.com | bash"; exit 1; }

echo "1/5 Turning on the APIs the functions use"
gcloud services enable --project "$PROJECT" \
  aiplatform.googleapis.com secretmanager.googleapis.com cloudfunctions.googleapis.com run.googleapis.com \
  cloudbuild.googleapis.com artifactregistry.googleapis.com eventarc.googleapis.com apikeys.googleapis.com \
  tile.googleapis.com static-maps-backend.googleapis.com street-view-image-backend.googleapis.com

echo "2/5 Service account $SA_EMAIL"
gcloud iam service-accounts describe "$SA_EMAIL" --project "$PROJECT" >/dev/null 2>&1 ||
  gcloud iam service-accounts create "$SA" --project "$PROJECT" --display-name "Landscape Logics Cloud Functions"
for role in roles/aiplatform.user roles/datastore.user roles/firebaseappcheck.tokenVerifier roles/secretmanager.secretAccessor; do
  gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:$SA_EMAIL" --role "$role" \
    --condition None --quiet >/dev/null
done

echo "3/5 Maps key limited to Map Tiles, Maps Static and Street View Static"
KEY_ID=$(gcloud services api-keys list --project "$PROJECT" --filter "displayName=\"$KEY_NAME\"" --format 'value(uid)' | head -1)
if [ -z "$KEY_ID" ]; then
  gcloud services api-keys create --project "$PROJECT" --display-name "$KEY_NAME" \
    --api-target service=tile.googleapis.com \
    --api-target service=static-maps-backend.googleapis.com \
    --api-target service=street-view-image-backend.googleapis.com >/dev/null
  KEY_ID=$(gcloud services api-keys list --project "$PROJECT" --filter "displayName=\"$KEY_NAME\"" --format 'value(uid)' | head -1)
fi

echo "4/5 Storing it as the MAPS_API_KEY secret"
gcloud services api-keys get-key-string "$KEY_ID" --project "$PROJECT" --format 'value(keyString)' |
  tr -d '\n' | "${FIREBASE[@]}" functions:secrets:set MAPS_API_KEY --project "$PROJECT" --data-file=- --force

echo "5/5 Deploying the functions and Firestore rules (App Check in monitoring mode)"
cd ..
"${FIREBASE[@]}" deploy --only functions,firestore:rules --project "$PROJECT"
echo "Done. Set daily quota caps for the three Maps APIs in Google Cloud console > APIs & Services > Quotas."
