# Groundwork Cloud Functions

The only place Groundwork's apps reach Gemini or the Google Maps key. Field (Android and iOS), the web app and the
Windows capture window call these callable functions with the user's Firebase sign-in; no app ships or saves a
Gemini or Maps key.

| Function | Used by | What it does | Limits per person |
| --- | --- | --- | --- |
| `summarizeNotes` | Field | Summarizes field notes with Gemini (`SUMMARY_MODEL` in `src/model.ts`) | 6 a minute, 100 a day (team 1,000 a day) |
| `designGenerate` | Web app | Runs one AI design or proposal turn with one of `DESIGN_MODELS` | 15 a minute, 300 a day (team 2,000 a day) |
| `mapsKey` | Web, Windows, Field | Hands out the Google Maps key for one Property Capture or Google 3D capture | 10 an hour, 30 a day (team 300 a day) |

Each call must come from a verified Google account that is the owner or on the `access` list (the same list the
Firestore rules use). Gemini runs on Vertex AI in `armstrong-property-care-55f43` with the functions' service
account, so there is no Gemini key, and the paid Vertex terms apply (Google does not train on the prompts).
Counters live in Firestore under `rateLimits/`, which the rules close to every client.

## App Check

Every function asks for a one-time App Check token. While `ENFORCE_APP_CHECK` is `false` (the default) a call
without a valid token is logged (`App Check token not valid`) and still answered, so testers on debug builds and
old installs keep working. Once the logs show only expected callers, put `ENFORCE_APP_CHECK=true` in
`functions/.env` (ignored by git) and redeploy.

## Setup (once)

`bash scripts/setup.sh` (from `apps/web/functions`, signed in to gcloud and firebase as a project Owner) does steps 1 to 3.

1. Create the service account `groundwork-functions@armstrong-property-care-55f43.iam.gserviceaccount.com` with
   **Vertex AI User**, **Cloud Datastore User**, **Firebase App Check Token Verifier** and **Secret Manager Secret
   Accessor**, and enable the Vertex AI, Secret Manager, Cloud Functions and Cloud Run APIs.
2. Create a Google Maps key limited to Map Tiles API, Maps Static API and Street View Static API, with daily quota
   caps, and store it: `firebase functions:secrets:set MAPS_API_KEY`.
3. From `apps/web`: `firebase deploy --only functions,firestore:rules`.

## Checks

`npm test` builds the functions and runs the rate-limit and request-validation tests. CI runs it on every pull
request.
