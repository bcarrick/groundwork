// The web app: Studio with the web edition (Google sign-in, Firestore sync) and the browser platform layer.
// /p/{id} is a homeowner proposal link instead: a small public viewer with no sign-in (packages/studio src/share/).
const share = /^\/p\/([A-Za-z0-9]{20,64})\/?$/.exec(location.pathname);
if (share) void import('@landscapelogics/studio/share/homeownerMain').then((m) => m.startHomeownerPage(share[1]));
else void import('@landscapelogics/studio/main');
