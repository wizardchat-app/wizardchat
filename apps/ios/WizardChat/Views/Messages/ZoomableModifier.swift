import SwiftUI

struct Zoomable: ViewModifier {
    private static let maxScale: CGFloat = 5
    private static let doubleTapScale: CGFloat = 2.5

    @State private var scale: CGFloat = 1
    @State private var baseScale: CGFloat = 1
    @State private var offset: CGSize = .zero
    @State private var baseOffset: CGSize = .zero

    var dismissOffset: Binding<CGSize>?
    var onDismiss: (() -> Void)?
    var onTap: (() -> Void)?
    var onTransform: ((CGFloat, CGSize) -> Void)?

    func body(content: Content) -> some View {
        GeometryReader { geo in
            content
                .scaleEffect(scale)
                .offset(offset)
                .frame(width: geo.size.width, height: geo.size.height)
                .contentShape(Rectangle())
                .gesture(
                    DragGesture()
                        .onChanged { value in
                            offset = clamped(CGSize(width: baseOffset.width + value.translation.width,
                                                    height: baseOffset.height + value.translation.height),
                                             scale: scale, in: geo.size)
                        }
                        .onEnded { _ in baseOffset = offset },
                    isEnabled: scale > 1
                )
                .modifier(DragToDismiss(offset: dismissOffset, onDismiss: onDismiss, isEnabled: scale <= 1))
                .simultaneousGesture(
                    MagnifyGesture()
                        .onChanged { value in
                            scale = min(max(baseScale * value.magnification, 1), Self.maxScale)
                            offset = clamped(offset, scale: scale, in: geo.size)
                        }
                        .onEnded { _ in
                            if scale < 1.05 { reset() } else {
                                baseScale = scale
                                baseOffset = offset
                            }
                        }
                )
                .onTapGesture(count: 2) { location in
                    withAnimation(.snappy) {
                        if scale > 1 {
                            reset()
                        } else {
                            scale = Self.doubleTapScale
                            baseScale = scale
                            offset = clamped(CGSize(width: (geo.size.width / 2 - location.x) * (scale - 1),
                                                    height: (geo.size.height / 2 - location.y) * (scale - 1)),
                                             scale: scale, in: geo.size)
                            baseOffset = offset
                        }
                    }
                }
                .onTapGesture(count: 1) { onTap?() }
                .onChange(of: scale, initial: true) { onTransform?(scale, offset) }
                .onChange(of: offset) { onTransform?(scale, offset) }
        }
    }

    private func reset() {
        scale = 1
        baseScale = 1
        offset = .zero
        baseOffset = .zero
    }

    private func clamped(_ offset: CGSize, scale: CGFloat, in size: CGSize) -> CGSize {
        let maxX = size.width * (scale - 1) / 2
        let maxY = size.height * (scale - 1) / 2
        return CGSize(width: min(max(offset.width, -maxX), maxX), height: min(max(offset.height, -maxY), maxY))
    }
}

extension View {
    func zoomable(dismissOffset: Binding<CGSize>? = nil, onDismiss: (() -> Void)? = nil, onTap: (() -> Void)? = nil,
                  onTransform: ((CGFloat, CGSize) -> Void)? = nil) -> some View {
        modifier(Zoomable(dismissOffset: dismissOffset, onDismiss: onDismiss, onTap: onTap, onTransform: onTransform))
    }
}

struct DragToDismiss: ViewModifier {
    var offset: Binding<CGSize>?
    var onDismiss: (() -> Void)?
    var isEnabled = true

    func body(content: Content) -> some View {
        content.gesture(DismissPan(
            isEnabled: isEnabled && offset != nil,
            onChange: { offset?.wrappedValue = $0 },
            onEnd: { translation, velocity in
                if translation.height > 120 || velocity.height > 800 {
                    onDismiss?()
                } else {
                    withAnimation(.snappy) { offset?.wrappedValue = .zero }
                }
            }
        ))
    }
}

private struct DismissPan: UIGestureRecognizerRepresentable {
    let isEnabled: Bool
    let onChange: (CGSize) -> Void
    let onEnd: (CGSize, CGSize) -> Void

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator() }

    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let pan = UIPanGestureRecognizer()
        pan.delegate = context.coordinator
        pan.isEnabled = isEnabled
        return pan
    }

    func updateUIGestureRecognizer(_ recognizer: UIPanGestureRecognizer, context: Context) {
        recognizer.isEnabled = isEnabled
    }

    func handleUIGestureRecognizerAction(_ recognizer: UIPanGestureRecognizer, context: Context) {
        let translation = recognizer.translation(in: nil)
        switch recognizer.state {
        case .changed:
            onChange(CGSize(width: translation.x, height: translation.y))
        case .ended, .cancelled:
            let velocity = recognizer.velocity(in: nil)
            onEnd(CGSize(width: translation.x, height: translation.y), CGSize(width: velocity.x, height: velocity.y))
        default:
            break
        }
    }

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
            guard let pan = recognizer as? UIPanGestureRecognizer else { return true }
            let velocity = pan.velocity(in: pan.view)
            return velocity.y > 0 && velocity.y > abs(velocity.x) * 1.2
        }
    }
}
