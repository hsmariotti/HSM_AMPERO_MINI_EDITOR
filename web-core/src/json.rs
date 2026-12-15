//! The little JSON the page reads, written by hand to stay free of dependencies.

use hsm_proto::backup::Backup;
use hsm_proto::catalog::{Catalog, Control};
use hsm_proto::preset::{Aim, Preset, BLOCKS, JACK_PEDAL, KNOBS_ON_PEDAL, PARAMS, TARGETS};
use hsm_session::{Event, HsmState};

pub fn string(text: &str) -> String {
    let mut out = String::from("\"");
    for c in text.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            c if c < ' ' => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn list<T>(items: impl IntoIterator<Item = T>, each: impl Fn(T) -> String) -> String {
    format!("[{}]", items.into_iter().map(each).collect::<Vec<_>>().join(","))
}

fn number<T: std::fmt::Display>(value: T) -> String {
    value.to_string()
}

fn aim(a: Aim) -> String {
    format!("\"module\":{},\"effect\":{},\"param\":{}", a.module, a.effect, a.param)
}

fn preset(p: &Preset) -> String {
    let blocks = list(0..BLOCKS, |b| {
        format!(
            "{{\"on\":{},\"model\":{},\"params\":{}}}",
            p.block_on(b),
            p.model(b),
            list(0..PARAMS, |i| number(p.param(b, i)))
        )
    });
    // CTRL switches, quick access knobs and the targets of the jack's expression pedal
    let ctrl = list(p.ctrl_blocks(), number);
    let knobs = list(0..KNOBS_ON_PEDAL, |i| format!("{{{}}}", aim(p.knob(i))));
    let exp = list(0..TARGETS, |t| {
        let e = p.expression(JACK_PEDAL, t);
        format!("{{{},\"min\":{},\"max\":{},\"curve\":{}}}", aim(e.aim), e.min, e.max, e.curve)
    });
    format!(
        "{{\"name\":{},\"volume\":{},\"bpm\":{},\"chain\":{},\"blocks\":{blocks},\"ctrl\":{ctrl},\"knobs\":{knobs},\"exp\":{exp},\"expVolume\":{}}}",
        string(&p.name()),
        p.volume(),
        p.bpm(),
        p.chain().map_or_else(|| "null".to_string(), |c| list(c, number)),
        p.pedal_use(JACK_PEDAL) == 0,
    )
}

fn hsm(state: &HsmState) -> String {
    format!(
        "{{\"type\":\"hsm\",\"settings\":{},\"eq\":{{\"on\":{},\"bands\":{}}},\"theme\":{},\"functions\":{},\"themes\":{}}}",
        list(state.settings.0, number),
        state.eq.on,
        list(state.eq.bands, |b| format!("{{\"value\":{},\"min\":{},\"max\":{}}}", b.value, b.min, b.max)),
        state.theme,
        list(&state.functions, |s| string(s)),
        list(&state.themes, |s| string(s)),
    )
}

pub fn event(event: &Event) -> String {
    match event {
        Event::Connected(info) => {
            let hsm = info.map_or_else(
                || "null".to_string(),
                |i| {
                    format!(
                        "{{\"major\":{},\"minor\":{},\"settings\":{},\"eq\":{},\"scenes\":{}}}",
                        i.major,
                        i.minor,
                        i.settings(),
                        i.eq(),
                        i.scenes()
                    )
                },
            );
            format!("{{\"type\":\"connected\",\"hsm\":{hsm}}}")
        }
        Event::Disconnected(why) => format!("{{\"type\":\"disconnected\",\"why\":{}}}", string(why)),
        Event::Current(p, bank, patch) => format!(
            "{{\"type\":\"current\",\"bank\":{},\"patch\":{patch},\"preset\":{}}}",
            *bank as u8,
            preset(p)
        ),
        Event::Name(bank, patch, name) => format!(
            "{{\"type\":\"name\",\"bank\":{},\"patch\":{patch},\"name\":{}}}",
            *bank as u8,
            string(name)
        ),
        Event::Saved(patch) => format!("{{\"type\":\"saved\",\"patch\":{patch}}}"),
        Event::Copied(label, name) => {
            format!("{{\"type\":\"copied\",\"label\":{},\"name\":{}}}", string(label), string(name))
        }
        Event::Exported(label, name, backup) => format!(
            "{{\"type\":\"exported\",\"label\":{},\"name\":{},\"text\":{}}}",
            string(label),
            string(name),
            string(&backup.to_text())
        ),
        Event::Progress(what, done, total) => {
            format!("{{\"type\":\"progress\",\"what\":{},\"done\":{done},\"total\":{total}}}", string(what))
        }
        Event::Backup(_, backup) => format!(
            "{{\"type\":\"backup\",\"presets\":{},\"scenes\":{},\"text\":{}}}",
            backup.presets.len(),
            backup.scenes.len(),
            string(&backup.to_text())
        ),
        Event::Done(result) => {
            let (ok, message) = match result {
                Ok(message) => (true, message),
                Err(message) => (false, message),
            };
            format!("{{\"type\":\"done\",\"ok\":{ok},\"message\":{}}}", string(message))
        }
        Event::Scenes(s) => format!(
            "{{\"type\":\"scenes\",\"current\":{},\"present\":{},\"record\":{},\"names\":{},\"colours\":{}}}",
            s.current,
            s.present,
            s.has_record,
            list(s.names, number),
            list(s.colours, number),
        ),
        Event::Hsm(state) => hsm(state),
        Event::UserNames(names) => format!(
            "{{\"type\":\"userNames\",\"ir\":{},\"nam\":{}}}",
            list(&names.irs, |s| string(s)),
            list(&names.clones, |s| string(s)),
        ),
    }
}

pub fn backup(backup: &Backup) -> String {
    format!(
        "{{\"presets\":{}}}",
        list(&backup.presets, |p| format!(
            "{{\"patch\":{},\"name\":{},\"scenes\":{}}}",
            p.patch(),
            string(&p.name()),
            backup.scenes.contains_key(&p.patch())
        ))
    )
}

pub fn catalog(catalog: &Catalog) -> String {
    list(0..BLOCKS, |block| {
        list(catalog.models(block), |model| {
            let params = list(&model.params, |p| {
                let control = match &p.control {
                    Control::Switch => "\"type\":\"switch\"".to_string(),
                    Control::Choice(items) => {
                        format!("\"type\":\"choice\",\"choices\":{}", list(items, |s| string(s)))
                    }
                    Control::Range { raw_min, raw_max, shown_min, shown_max } => format!(
                        "\"type\":\"range\",\"min\":{raw_min},\"max\":{raw_max},\"smin\":{shown_min},\"smax\":{shown_max}"
                    ),
                };
                format!(
                    "{{\"i\":{},\"name\":{},\"def\":{},\"follows\":{},{control}}}",
                    p.index,
                    string(&p.name),
                    p.default,
                    p.follows.as_deref().map_or_else(|| "null".to_string(), string),
                )
            });
            format!("{{\"code\":{},\"name\":{},\"params\":{params}}}", model.code, string(&model.name))
        })
    })
}
