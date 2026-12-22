import SwiftUI
import UIKit

/// The sticker picker as the composer's input view, so the system swaps it with the keyboard.
@MainActor
final class PickerKeyboard {
    var onClose: () -> Void = {}
    var lift = PickerLift()

    private(set) lazy var view: PickerInputView = {
        let input = PickerInputView(frame: .zero, inputViewStyle: .default)
        input.allowsSelfSizing = true
        input.translatesAutoresizingMaskIntoConstraints = false
        input.backgroundColor = .clear
        let content = host.view!
        content.backgroundColor = .clear
        content.translatesAutoresizingMaskIntoConstraints = false
        input.addSubview(content)
        contentTop = content.topAnchor.constraint(equalTo: input.topAnchor)
        contentHeight = content.heightAnchor.constraint(equalToConstant: collapsed)
        height = input.heightAnchor.constraint(equalToConstant: collapsed)
        NSLayoutConstraint.activate([
            height,
            contentTop,
            content.leadingAnchor.constraint(equalTo: input.leadingAnchor),
            content.trailingAnchor.constraint(equalTo: input.trailingAnchor),
            contentHeight,
        ])
        return input
    }()

    private lazy var host: UIHostingController<AnyView> = {
        let host = UIHostingController(rootView: AnyView(EmptyView()))
        // The panel keeps its size while dragged off the bottom, so it pads for the home indicator itself
        host.safeAreaRegions = []
        return host
    }()
    private var contentTop: NSLayoutConstraint!
    private var contentHeight: NSLayoutConstraint!
    private var height: NSLayoutConstraint!
    private var collapsed: CGFloat = 300
    private var expanded = false
    private var contentKey: String?

    private var expandedHeight: CGFloat {
        max((window?.bounds.height ?? 0) * 0.5 + bottomInset, collapsed)
    }
    private var base: CGFloat { expanded ? expandedHeight : collapsed }
    var bottomInset: CGFloat { window?.safeAreaInsets.bottom ?? 0 }
    private var window: UIWindow? { (UIApplication.shared.connectedScenes.first as? UIWindowScene)?.keyWindow }

    // Rebuilt only when what it shows changes, not on every composer update
    func setContent(key: String, style: UIUserInterfaceStyle, _ content: () -> AnyView) {
        guard key != contentKey else { return }
        contentKey = key
        view.windowStyle = style
        host.rootView = content()
    }

    func reset(height: CGFloat) {
        contentKey = nil
        collapsed = height
        expanded = false
        settle()
    }

    // Resizing the input view relays out the whole room, too slow to follow a finger, so a drag only moves the
    // panel and the composer, and the size changes once on release
    func dragChanged(_ translation: CGFloat) {
        move(max(translation, base - expandedHeight))
    }

    func dragEnded(_ predicted: CGFloat) {
        let threshold = WZ.Space.space11
        if predicted > threshold && !(expanded && predicted < expandedHeight - collapsed + threshold) {
            withAnimation(.smooth(duration: 0.35)) { lift.offset = 0 }
            UIView.animate(withDuration: 0.35) { self.view.superview?.transform = .identity }
            onClose()
            return
        }
        var next = expanded
        if predicted < -threshold {
            next = true
        } else if predicted > threshold {
            next = false
        }
        resize(expanded: next)
    }

    func collapse() {
        guard expanded else { return }
        if view.window == nil {
            expanded = false
            settle()
        } else {
            resize(expanded: false)
        }
    }

    private func resize(expanded next: Bool) {
        let target = base - (next ? expandedHeight : collapsed)
        // Moves to the new size first and resizes once it's there, as the keyboard area jumps to its new size
        withAnimation(.spring(duration: 0.3, bounce: 0)) { lift.offset = target }
        UIView.animate(withDuration: 0.3, delay: 0, usingSpringWithDamping: 1, initialSpringVelocity: 0) {
            self.move(target, lifting: false)
        } completion: { _ in
            self.expanded = next
            var instant = Transaction()
            instant.disablesAnimations = true
            withTransaction(instant) { self.lift.offset = 0 }
            UIView.performWithoutAnimation { self.settle() }
        }
    }

    // Dragged down, the whole keyboard area slides, as the system draws a backdrop behind the panel; dragged up,
    // the panel grows past its top
    private func move(_ offset: CGFloat, lifting: Bool = true) {
        _ = view
        view.superview?.transform = CGAffineTransform(translationX: 0, y: max(offset, 0))
        contentHeight.constant = base - min(offset, 0)
        contentTop.constant = min(offset, 0)
        view.layoutIfNeeded()
        if lifting { lift.offset = offset }
    }

    private func settle() {
        _ = view
        view.superview?.transform = .identity
        contentTop.constant = 0
        contentHeight.constant = base
        height.constant = base
        view.layoutIfNeeded()
        // Re-reads the size, so the composer and timeline follow the panel's top
        UIApplication.shared.sendAction(#selector(UIResponder.reloadInputViews), to: nil, from: nil, for: nil)
    }
}

// Context menus take their style from the window, and the keyboard's follows the system instead of the app's theme
final class PickerInputView: UIInputView {
    var windowStyle = UIUserInterfaceStyle.unspecified {
        didSet { window?.overrideUserInterfaceStyle = windowStyle }
    }

    override func willMove(toWindow newWindow: UIWindow?) {
        super.willMove(toWindow: newWindow)
        guard newWindow !== window else { return }
        window?.overrideUserInterfaceStyle = .unspecified
        newWindow?.overrideUserInterfaceStyle = windowStyle
    }
}

@Observable
final class PickerLift {
    var offset: CGFloat = 0
}

struct PickerLiftOffset: ViewModifier {
    let lift: PickerLift

    func body(content: Content) -> some View {
        content.offset(y: lift.offset)
    }
}


// The list's newest message follows the composer while the picker is dragged. The list ends at the top of the
// keyboard area, so once the drag down passes the margin it stretches down instead. It's flipped, so its top is
// the visual bottom.
struct PickerLiftMargin: ViewModifier {
    let lift: PickerLift
    let margin: CGFloat

    func body(content: Content) -> some View {
        let margin = max(margin - lift.offset, 0)
        let stretch = max(lift.offset - self.margin, 0)
        content
            .contentMargins(.top, margin + 8, for: .scrollContent)
            .contentMargins(.top, margin, for: .scrollIndicators)
            .padding(.top, -stretch)
    }
}
