// SPDX-License-Identifier: Apache-2.0
import Foundation

/// HealthKit indicates whether a sheet is needed. It does not disclose the
/// user's per-type read authorization. No sample read is used to infer access.
public enum HealthIntentAuthorization {
    public enum Status { case unnecessary, shouldRequest, unknown }

    public static func prepare(available: Bool, current: @escaping () -> Bool,
                               explicitForegroundAction: @escaping () -> Bool,
                               status: (@escaping (Status) -> Void) -> Void,
                               request: @escaping (@escaping (Bool) -> Void) -> Void,
                               completion: @escaping (String?) -> Void) {
        guard current() else { return }
        guard available else { completion("healthkit_unavailable"); return }
        status { value in
            guard current() else { return }
            switch value {
            case .unnecessary: completion(nil)
            case .unknown: completion("healthkit_unavailable")
            case .shouldRequest:
                guard explicitForegroundAction() else { completion("healthkit_action_required"); return }
                request { accepted in
                    guard current() else { return }
                    completion(accepted ? nil : "healthkit_action_required")
                }
            }
        }
    }
}
