// The Landscape Logics account on this Mac: Google sign-in through the default browser (the same desktop flow and OAuth
// client as Landscape Logics for Windows), the access-list check, and a session kept in the keychain across launches. The
// same states as the web app's sign-in gate (src/cloud/auth.ts there).

import AppKit
import GroundworkCore
import Observation

@MainActor
@Observable
final class AccountStore {
    static let shared = AccountStore()

    enum Status: Equatable { case loading, signedOut, denied, signedIn }

    private(set) var status: Status = .loading
    private(set) var email: String?
    private(set) var role: AccountRole?
    private(set) var error: String?
    /// Google's sign-in page is open in the default browser.
    private(set) var waitingForBrowser = false

    @ObservationIgnored private var session: FirebaseSession?
    @ObservationIgnored private var pendingRedirect: LoopbackRedirect?
    @ObservationIgnored private var restoring = false
    @ObservationIgnored private let keychain = SessionKeychain()
    @ObservationIgnored let http: CloudHTTP = URLSessionHTTP()

    var isSignedIn: Bool { status == .signedIn }
    var uid: String? { isSignedIn ? session?.uid : nil }

    /// This account's projects on this Mac (Field visit imports go here). Shown in Projects & CRM while signed in.
    var projectsFolder: URL? {
        guard let uid, FieldVisits.isSafeSegment(uid) else { return nil }
        return FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Landscape Logics for Mac/Account/\(uid)/Projects", isDirectory: true)
    }

    /// Picks up the session saved at the last launch (once per launch).
    func restore() {
        guard !restoring else { return }
        restoring = true
        Task { await restoreSaved() }
    }

    private func restoreSaved() async {
        guard let saved = keychain.load() else {
            status = .signedOut
            return
        }
        session = saved
        email = saved.email
        do {
            let fresh = try await FirebaseAuthREST.refresh(saved, http: http)
            try? keychain.save(fresh)
            await checkAccess(fresh)
        } catch CloudError.server(let code, _) where (400..<500).contains(code) {
            // The sign-in was revoked or expired for good: sign in again.
            signOut()
        } catch {
            status = .denied
            self.error = "Couldn’t check your access because you’re offline. Connect and try again."
        }
    }

    /// Signs in with Google in the default browser. Returns quietly if the person cancels.
    func signIn() async {
        guard CloudConfig.isSignInConfigured else {
            error = CloudError.notConfigured.localizedDescription
            return
        }
        error = nil
        waitingForBrowser = true
        let redirect = LoopbackRedirect()
        pendingRedirect = redirect
        defer {
            waitingForBrowser = false
            pendingRedirect = nil
        }
        do {
            let redirectURI = try await redirect.start()
            let pkce = PKCE.make()
            let state = DesktopOAuth.randomState()
            NSWorkspace.shared.open(DesktopOAuth.authURL(clientID: CloudConfig.desktopClientID, pkce: pkce, state: state, redirectURI: redirectURI))
            let query = try await redirect.waitForRedirect(timeout: 300)
            if let failure = query["error"] {
                if failure == "access_denied" { return }
                throw CloudError.server(0, "Google sign-in failed (\(failure)).")
            }
            // A redirect without our state didn't come from the sign-in we started.
            guard let code = query["code"], query["state"] == state else { throw CloudError.interrupted }
            let tokens = try await DesktopOAuth.exchange(code: code, pkce: pkce, redirectURI: redirectURI,
                                                         clientID: CloudConfig.desktopClientID, clientSecret: CloudConfig.desktopClientSecret, http: http)
            let signedIn = try await FirebaseAuthREST.signIn(googleIDToken: tokens.idToken, http: http)
            try keychain.save(signedIn)
            await checkAccess(signedIn)
        } catch is CancellationError {
            return
        } catch {
            self.error = error.localizedDescription
        }
    }

    /// Stops a sign-in that is waiting for the browser.
    func cancelSignIn() {
        pendingRedirect?.cancel()
    }

    /// Checks the access list again (after an error, or once an admin has added you).
    func recheckAccess() async {
        guard session != nil else { return }
        error = nil
        do {
            await checkAccess(try await validSession())
        } catch {
            status = .denied
            self.error = "Couldn’t check your access: \(error.localizedDescription)"
        }
    }

    func signOut() {
        pendingRedirect?.cancel()
        session = nil
        email = nil
        role = nil
        error = nil
        keychain.delete()
        status = .signedOut
        AccountSync.shared.stop()
    }

    /// The session with an ID token good for a few more minutes, for Firestore and Storage requests.
    func validSession() async throws -> FirebaseSession {
        guard var current = session else { throw CloudError.interrupted }
        if current.expiresSoon() {
            current = try await FirebaseAuthREST.refresh(current, http: http)
            session = current
            try? keychain.save(current)
        }
        return current
    }

    private func checkAccess(_ signedIn: FirebaseSession) async {
        session = signedIn
        email = signedIn.email
        status = .loading
        do {
            let found = try await AccountAccess.role(for: signedIn, http: http)
            role = found
            status = found == nil ? .denied : .signedIn
            error = nil
            if let folder = projectsFolder {
                try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                CRMStore.shared.addWatchedFolder(folder)
            }
            if found != nil { AccountSync.shared.startBackground() }
        } catch {
            role = nil
            status = .denied
            self.error = "Couldn’t check your access: \(error.localizedDescription)"
        }
    }
}
