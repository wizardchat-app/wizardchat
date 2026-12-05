use std::{cell::RefCell, fmt::Write};

use js_sys::Function;
use tracing::{
    field::{Field, Visit},
    Event, Level, Subscriber,
};
use tracing_subscriber::{filter::Targets, layer::Context, Layer};
use wasm_bindgen::JsValue;

thread_local! {
    static SINK: RefCell<Option<Function>> = const { RefCell::new(None) };
}

pub fn set(sink: Function) {
    SINK.with(|s| *s.borrow_mut() = Some(sink));
}

pub fn filter() -> Targets {
    wizardchat_core::logging::LOG_FILTER
        .parse()
        .unwrap_or_else(|_| Targets::new().with_default(Level::INFO))
}

pub struct LogSink;

struct Line(String);

impl Visit for Line {
    fn record_debug(&mut self, field: &Field, value: &dyn std::fmt::Debug) {
        if field.name() == "message" {
            let _ = write!(self.0, " {value:?}");
        } else {
            let _ = write!(self.0, " {}={value:?}", field.name());
        }
    }

    fn record_str(&mut self, field: &Field, value: &str) {
        if field.name() == "message" {
            self.0.push(' ');
            self.0.push_str(value);
        } else {
            let _ = write!(self.0, " {}={value:?}", field.name());
        }
    }
}

impl<S: Subscriber> Layer<S> for LogSink {
    fn on_event(&self, event: &Event<'_>, _: Context<'_, S>) {
        SINK.with(|sink| {
            let Some(sink) = sink.borrow().clone() else {
                return;
            };
            let meta = event.metadata();
            let mut line = Line(format!("{} {}:", meta.level(), meta.target()));
            event.record(&mut line);
            let _ = sink.call1(&JsValue::NULL, &line.0.into());
        });
    }
}
