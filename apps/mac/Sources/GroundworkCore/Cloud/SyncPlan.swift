// What to do to bring this Mac's projects and clients level with the account: the web app's merge rules
// (startSync in src/cloud/sync.ts there), newest `modified` wins each way, and tombstones remove local copies that
// aren't newer.

import Foundation

public enum SyncAction: Equatable, Sendable {
    case download(String)
    case upload(String)
    case removeLocal(String)
}

public enum SyncPlan {
    /// `local`: id → modified (ms) of the copies on this Mac. `cloud`: id → (modified, deleted) of the account's records.
    /// `pendingDeletes`: projects deleted here whose tombstone hasn't reached the account yet; they're left alone
    /// (not downloaded again) until it does.
    public static func plan(local: [String: Double], cloud: [String: (modified: Double, deleted: Bool)],
                            pendingDeletes: Set<String> = []) -> [SyncAction] {
        plan(local: local, cloud: cloud).filter { action in
            switch action {
            case .download(let id), .upload(let id), .removeLocal(let id): return !pendingDeletes.contains(id)
            }
        }
    }

    private static func plan(local: [String: Double], cloud: [String: (modified: Double, deleted: Bool)]) -> [SyncAction] {
        var actions: [SyncAction] = []
        for (id, rec) in cloud.sorted(by: { $0.key < $1.key }) {
            let mine = local[id]
            if rec.deleted {
                if let mine, mine <= rec.modified { actions.append(.removeLocal(id)) }
            } else if mine == nil || rec.modified > mine! {
                actions.append(.download(id))
            } else if mine! > rec.modified {
                actions.append(.upload(id))
            }
        }
        for (id, mine) in local.sorted(by: { $0.key < $1.key }) {
            guard let rec = cloud[id] else {
                actions.append(.upload(id))
                continue
            }
            if rec.deleted && mine > rec.modified { actions.append(.upload(id)) }
        }
        return actions
    }
}
