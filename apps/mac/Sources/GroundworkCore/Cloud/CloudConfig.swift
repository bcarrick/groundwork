// The Landscape Logics account in the cloud: the same Firebase project as the web app and Landscape Logics for Windows, so the same
// people, projects, clients and Field visits show up everywhere. This app talks to it over Firebase's REST APIs.
//
// The web config is public by design: Firebase protects the data with security rules (firestore.rules and
// storage.rules in the web repo), not by hiding the key. Who may sign in is the owner below plus the people on
// the access list (access/{email}), which admins edit from the web app's Manage access screen.

import Foundation

public enum CloudConfig {
    public static let apiKey = "AIzaSyBtI-vFrwXOfotVapSvv8840-Ny9Ed_0q8"
    public static let projectID = "armstrong-property-care-55f43"
    public static let storageBucket = "armstrong-property-care-55f43.firebasestorage.app"
    /// Always allowed and always an admin (also hard-coded in firestore.rules, so the list can't lock it out).
    public static let ownerEmail = "armstrongpropertycareco@gmail.com"

    /// Google sign-in uses the same OAuth client of type "Desktop app" as Landscape Logics for Windows (DESKTOP_OAUTH_CLIENT_ID
    /// and _SECRET in src/cloud/firebase.ts there), created in this Firebase project's Google Cloud console. Google
    /// treats a desktop client's secret as public, since it ships inside every installed copy. Empty = not set up yet.
    public static let desktopClientID = "286435275079-otdmtdvnaoud4u6v61nuo2k54kde5iq2.apps.googleusercontent.com"
    public static let desktopClientSecret = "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"

    public static var isSignInConfigured: Bool { !desktopClientID.isEmpty && !desktopClientSecret.isEmpty }

    // The separate free-tier Firebase project the in-app AI designer runs on (Gemini through Firebase AI Logic),
    // the same as aiFirebaseConfig in the web app's src/cloud/firebase.ts. Public by design, like the config above.
    public static let aiProjectID = "armstrong-property-care-ai"
    public static let aiAPIKey = "AIzaSyDND2Lo-lBSqW9v-pL8FvYbz3Vmx6gRs5E"
}
