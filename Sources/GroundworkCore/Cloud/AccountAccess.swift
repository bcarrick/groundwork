// Who may use Groundwork: the owner, or someone on the access list at access/{lowercase email}, the same check the
// web app makes (src/cloud/auth.ts there) and firestore.rules enforces.

import Foundation

public enum AccountRole: String, Sendable {
    case admin, member
}

public enum AccountAccess {
    /// The signed-in person's role, or nil if they aren't allowed in.
    public static func role(for session: FirebaseSession, http: CloudHTTP) async throws -> AccountRole? {
        let email = session.email.lowercased()
        guard !email.isEmpty, session.emailVerified else { return nil }
        if email == CloudConfig.ownerEmail { return .admin }
        guard let entry = try await FirestoreREST.getDocument("access/\(email)", idToken: session.idToken, http: http) else { return nil }
        return entry["role"]?.stringValue == "admin" ? .admin : .member
    }
}
