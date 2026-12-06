import SwiftUI

struct AudioRoutePicker: View {
    let snapshot: CallAudioRoutes.Snapshot
    let onChange: () -> Void

    var body: some View {
        Picker(selection: Binding(get: { snapshot.current?.id ?? "" }, set: { id in
            guard let route = snapshot.routes.first(where: { $0.id == id }) else { return }
            CallAudioRoutes.select(route)
            onChange()
        })) {
            ForEach(snapshot.routes) { route in
                Label(menu: Self.label(route), icon: Self.icon(route.kind)).tag(route.id)
            }
        } label: {
            Text(String(localized: "call.audioRoute.title"))
        }
        .pickerStyle(.inline)
    }

    private static func icon(_ kind: CallAudioRoutes.Kind) -> String {
        switch kind {
        case .earpiece: "ph-device-mobile-speaker-regular"
        case .speaker: "ph-speaker-simple-high-regular"
        case .headphones: "ph-headphones-regular"
        case .bluetooth: "ph-bluetooth-regular"
        }
    }

    private static func label(_ route: CallAudioRoutes.Route) -> String {
        switch route.kind {
        case .earpiece: String(localized: "call.audioRoute.earpiece")
        case .speaker: String(localized: "call.audioRoute.speaker")
        case .headphones: String(localized: "call.audioRoute.headphones")
        case .bluetooth: route.name.flatMap { $0.isEmpty ? nil : $0 } ?? String(localized: "call.audioRoute.bluetooth")
        }
    }
}
