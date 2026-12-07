// Sign-in screen and account menu, matching the web app's (src/ui/SignIn.tsx and AccountChip.tsx there).

import GroundworkCore
import SwiftUI

/// Shown until the allowed Google account is signed in.
struct AccountSignInView: View {
    @State private var account = AccountStore.shared

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                Image(systemName: "mountain.2.fill")
                    .font(.system(size: 22))
                    .foregroundStyle(.white)
                    .frame(width: 44, height: 44)
                    .background(RoundedRectangle(cornerRadius: 12).fill(Color(red: 0.22, green: 0.42, blue: 0.27)))
                VStack(alignment: .leading, spacing: 2) {
                    Text("Groundwork").font(.headline)
                    Text("Landscape Studio").font(.subheadline).foregroundStyle(.secondary)
                }
            }
            .padding(.bottom, 6)
            content
            if let error = account.error {
                Text(error)
                    .font(.callout)
                    .foregroundStyle(.red)
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(28)
        .frame(width: 420)
        .background(RoundedRectangle(cornerRadius: 16).fill(.background).shadow(radius: 12))
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    @ViewBuilder private var content: some View {
        switch account.status {
        case .loading:
            HStack(spacing: 10) {
                ProgressView().controlSize(.small)
                Text("Loading…").foregroundStyle(.secondary)
            }
        case .denied:
            Text("This account doesn’t have access").font(.title2.bold())
            Text("You’re signed in as \(Text(account.email ?? "").bold()). Groundwork is private: ask its owner to add this address, or sign in with an account that has access.")
                .fixedSize(horizontal: false, vertical: true)
            Button("Use a Different Account") {
                account.signOut()
                Task { await account.signIn() }
            }
            .buttonStyle(.borderedProminent)
            HStack {
                Button("Check Again") { Task { await account.recheckAccess() } }
                Button("Sign Out") { account.signOut() }
            }
        case .signedOut, .signedIn:
            if account.waitingForBrowser {
                Text("Finish signing in in your browser").font(.title2.bold())
                Text("Google’s sign-in page opened in your web browser. Choose your account there, then come back to Groundwork.")
                    .fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 10) {
                    ProgressView().controlSize(.small)
                    Text("Waiting for Google…").foregroundStyle(.secondary)
                }
                Button("Cancel") { account.cancelSignIn() }
            } else {
                Text("Sign in to continue").font(.title2.bold())
                Text("Your projects are saved to your account, so they’re there on any computer you sign in from.")
                    .fixedSize(horizontal: false, vertical: true)
                Button {
                    Task { await account.signIn() }
                } label: {
                    Label("Continue with Google", systemImage: "person.crop.circle")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
            }
        }
    }
}

/// The signed-in account, with Sign Out.
struct AccountMenu: View {
    @State private var account = AccountStore.shared

    var body: some View {
        if account.isSignedIn, let email = account.email {
            Menu {
                Text(email)
                Text(account.role == .admin ? "Admin" : "Member")
                Divider()
                Button("Sign Out") { account.signOut() }
            } label: {
                Label(email, systemImage: "person.crop.circle")
            }
            .menuStyle(.borderlessButton)
            .fixedSize()
            .help("Signed in to your Groundwork account")
        }
    }
}

/// Account items in the app menu.
struct AccountCommands: Commands {
    var body: some Commands {
        CommandGroup(after: .appInfo) {
            AccountMenuItems()
        }
    }
}

private struct AccountMenuItems: View {
    @State private var account = AccountStore.shared
    var body: some View {
        if account.isSignedIn {
            Button("Sign Out of \(account.email ?? "Groundwork")") { account.signOut() }
        } else {
            Button("Sign In to Groundwork…") { Task { await account.signIn() } }
                .disabled(account.waitingForBrowser)
        }
        Divider()
    }
}
