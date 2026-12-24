import ExpoModulesCore
import UIKit

/// Holds a UIKit background task while an assistant is working, so a reply
/// that is already on its way can land after the user leaves the app. iOS
/// allows about 30 seconds; JS retries a request that was cut off.
public class PatchworkAgentModule: Module {
  private var task: UIBackgroundTaskIdentifier = .invalid

  public func definition() -> ModuleDefinition {
    Name("PatchworkAgent")

    Function("begin") { (_: String, _: String, _: String) in
      DispatchQueue.main.async { self.hold() }
    }

    Function("update") { (_: String) in }

    Function("end") {
      DispatchQueue.main.async { self.release() }
    }

    OnDestroy {
      DispatchQueue.main.async { self.release() }
    }
  }

  private func hold() {
    guard task == .invalid else { return }
    task = UIApplication.shared.beginBackgroundTask(withName: "Patchwork assistant") { [weak self] in
      self?.release()
    }
  }

  private func release() {
    guard task != .invalid else { return }
    UIApplication.shared.endBackgroundTask(task)
    task = .invalid
  }
}
