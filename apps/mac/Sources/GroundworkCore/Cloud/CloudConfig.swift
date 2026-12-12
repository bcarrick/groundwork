// The Landscape Logics account in the cloud: the same Firebase project as the web app and Landscape Logics for Windows, so the same
// people, projects, clients and Field visits show up everywhere. This app talks to it over Firebase's REST APIs.
//
// The web config is public by design: Firebase protects the data with security rules (firestore.rules and
// storage.rules in the web repo), not by hiding the key. Who may sign in is the owner below plus the people on
// the access list (access/{email}), which admins edit from the web app's Manage access screen.

import Foundation

public enum CloudConfig {
    public static let apiKey = "AIzaSyBEScI1v5FL1dj4bnzBAa6Z1iMUIt2DUGg"
    public static let projectID = "landscape-logics"
    public static let storageBucket = "landscape-logics.firebasestorage.app"
    /// Always allowed and always an admin (also hard-coded in firestore.rules, so the list can't lock it out).
    public static let ownerEmail = "armstrongpropertycareco@gmail.com"

    /// Google sign-in uses the same OAuth client of type "Desktop app" as Landscape Logics for Windows (DESKTOP_OAUTH_CLIENT_ID
    /// and _SECRET in packages/studio/src/cloud/firebase.ts). This one was created in the old Armstrong Firebase
    /// project; replace it in both places with a Desktop app client made in landscape-logics' Google Cloud console
    /// (APIs & Services > Credentials). Google treats a desktop client's secret as public, since it ships inside every
    /// installed copy. Empty = not set up yet.
    public static let desktopClientID = "286435275079-otdmtdvnaoud4u6v61nuo2k54kde5iq2.apps.googleusercontent.com"
    public static let desktopClientSecret = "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"

    public static var isSignInConfigured: Bool { !desktopClientID.isEmpty && !desktopClientSecret.isEmpty }

    // The AI designer goes through this project's designGenerate Cloud Function (see AI/Gemini.swift), so there is no
    // separate AI project or Gemini key.
}
