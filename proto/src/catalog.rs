//! Effect names and parameter ranges, read at run time from the official Ampero Editor's
//! `algorithm_50.xml`. Hotone's list is never copied into this project.
//!
//! The file is not strictly valid XML (some tags repeat an attribute), hence the small
//! forgiving reader below.

use crate::preset::{BLOCKS, BLOCK_NAMES, PARAMS};

#[derive(Clone, Debug, PartialEq)]
pub enum Control {
    /// Stored as `raw_min..=raw_max`, shown as `shown_min..=shown_max`.
    Range { raw_min: u16, raw_max: u16, shown_min: f32, shown_max: f32 },
    Choice(Vec<String>),
    Switch,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Param {
    pub index: u8,
    pub name: String,
    pub default: u16,
    pub control: Control,
    /// The name of a switch that, when on, makes this value follow the tap tempo.
    pub follows: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Model {
    pub code: u16,
    pub name: String,
    pub params: Vec<Param>,
}

#[derive(Clone, Debug, Default)]
pub struct Catalog {
    blocks: [Vec<Model>; BLOCKS],
}

impl Catalog {
    pub fn models(&self, block: usize) -> &[Model] {
        &self.blocks[block]
    }

    pub fn model(&self, block: usize, code: u16) -> Option<&Model> {
        self.blocks[block].iter().find(|m| m.code == code)
    }

    pub fn is_empty(&self) -> bool {
        self.blocks.iter().all(Vec::is_empty)
    }

    pub fn parse(text: &str) -> Catalog {
        let mut catalog = Catalog::default();
        let mut block: Option<usize> = None;
        let mut model: Option<Model> = None;
        let mut choosing = false;
        for tag in (Tags { rest: text }) {
            if tag.closing {
                match tag.name {
                    "Algorithm" => {
                        if let (Some(block), Some(model)) = (block, model.take()) {
                            catalog.blocks[block].push(model);
                        }
                    }
                    "Combox" => choosing = false,
                    "Catalog" => block = None,
                    _ => {}
                }
                continue;
            }
            match tag.name {
                "Catalog" => {
                    block = tag
                        .get("Name")
                        .and_then(|n| BLOCK_NAMES.iter().position(|b| *b == n));
                }
                "Algorithm" => {
                    let number = |key| tag.get(key).and_then(|v| v.trim().parse::<u16>().ok());
                    if let (Some(base), Some(child)) = (number("BaseIndex"), number("ChildIndex")) {
                        let code = base + child;
                        let name = match tag.get("Name").unwrap_or("").trim() {
                            "" => format!("User {}", child + 1),
                            name => unescape(name),
                        };
                        model = Some(Model { code, name, params: Vec::new() });
                    }
                }
                "Knob" | "Slider" | "TextEditor" | "Switch" | "Combox" => {
                    if let Some(model) = model.as_mut() {
                        if let Some(mut param) = param(&tag) {
                            // The list has given two controls one number before (a switch after a
                            // knob): the pedal keeps the later one in the next free place.
                            while model.params.iter().any(|p| p.index == param.index) {
                                param.index += 1;
                            }
                            if tag.name == "Combox" && !tag.self_closing {
                                choosing = true;
                            }
                            model.params.push(param);
                        }
                    }
                }
                "Menu" if choosing => {
                    if let Some(Control::Choice(items)) =
                        model.as_mut().and_then(|m| m.params.last_mut()).map(|p| &mut p.control)
                    {
                        items.push(unescape(tag.get("Name").unwrap_or("?")));
                    }
                }
                _ => {}
            }
        }
        catalog
    }
}

fn param(tag: &Tag<'_>) -> Option<Param> {
    let number = |key: &str| tag.get(key).and_then(|v| v.trim().parse::<f32>().ok());
    let id = number("ID")? as usize;
    if !(1..=PARAMS).contains(&id) {
        return None;
    }
    let control = match tag.name {
        "Switch" => Control::Switch,
        "Combox" => Control::Choice(Vec::new()),
        _ => {
            let shown_min = number("DisplayMin").unwrap_or(0.0);
            let shown_max = number("DisplayMax").unwrap_or(100.0);
            let (raw_min, raw_max) = match (number("Min"), number("Max")) {
                (Some(min), Some(max)) => (min, max),
                _ => (shown_min, shown_max),
            };
            let clamp = |v: f32| v.clamp(0.0, 16383.0).round() as u16;
            Control::Range { raw_min: clamp(raw_min), raw_max: clamp(raw_max), shown_min, shown_max }
        }
    };
    Some(Param {
        index: (id - 1) as u8,
        name: unescape(tag.get("Name").unwrap_or("?")),
        default: number("DefaultValue").unwrap_or(0.0).clamp(0.0, 16383.0) as u16,
        control,
        follows: tag.get("bind").map(unescape),
    })
}

fn unescape(text: &str) -> String {
    text.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

struct Tag<'a> {
    name: &'a str,
    closing: bool,
    self_closing: bool,
    attributes: Vec<(&'a str, &'a str)>,
}

impl<'a> Tag<'a> {
    /// The first of repeated attributes wins.
    fn get(&self, key: &str) -> Option<&'a str> {
        self.attributes.iter().find(|(k, _)| *k == key).map(|(_, v)| *v)
    }
}

struct Tags<'a> {
    rest: &'a str,
}

impl<'a> Iterator for Tags<'a> {
    type Item = Tag<'a>;

    fn next(&mut self) -> Option<Tag<'a>> {
        loop {
            let start = self.rest.find('<')?;
            self.rest = &self.rest[start + 1..];
            if let Some(comment) = self.rest.strip_prefix("!--") {
                let end = comment.find("-->")?;
                self.rest = &comment[end + 3..];
                continue;
            }
            // find the closing bracket, ignoring those inside quotes
            let mut quoted = false;
            let end = self.rest.char_indices().find(|(_, c)| {
                if *c == '"' {
                    quoted = !quoted;
                }
                *c == '>' && !quoted
            })?;
            let mut body = &self.rest[..end.0];
            self.rest = &self.rest[end.0 + 1..];
            if body.starts_with('?') || body.starts_with('!') {
                continue;
            }
            let closing = body.starts_with('/');
            let self_closing = body.ends_with('/');
            body = body.trim_start_matches('/').trim_end_matches('/');
            let name_end = body.find(char::is_whitespace).unwrap_or(body.len());
            let (name, mut tail) = body.split_at(name_end);
            let mut attributes = Vec::new();
            while let Some(equals) = tail.find('=') {
                let key = tail[..equals].trim();
                let after = tail[equals + 1..].trim_start();
                let Some(value) = after.strip_prefix('"') else { break };
                let Some(close) = value.find('"') else { break };
                attributes.push((key, &value[..close]));
                tail = &value[close + 1..];
            }
            return Some(Tag { name, closing, self_closing, attributes });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An invented excerpt in the file's shape.
    const SAMPLE: &str = r#"<?xml version="1.0"?>
    <Modules>
      <!-- a > comment -->
      <Catalog Name ="FX2" >
        <Algorithm Module = "FX2" Name      = "Test &amp; Drive" ChildIndex="2"  BaseIndex="48" Index="0">
          <Knob Name     ="Gain" DefaultValue="25"  ID="1" DisplayMax="100.0" DisplayMin="0.0" Image="a" Image="b"/>
          <Combox  DefaultValue="1"  ID="2" Name     ="Mode">
            <Menu Name      = "I"/>
            <Menu Name      = "II"/>
          </Combox>
          <Switch Name="Sync" DefaultValue="0" ID="3" />
          <Knob Name="Time" DefaultValue="430" ID="4" DisplayMax="4000.0" DisplayMin="20.0" Max="3980.0" Min="0.0" bind="Sync"/>
        </Algorithm>
        <Algorithm Name="" ChildIndex="0" BaseIndex="144"></Algorithm>
      </Catalog>
    </Modules>"#;

    #[test]
    fn a_repeated_number_moves_the_later_control_to_the_next_free_one() {
        let catalog = Catalog::parse(
            r#"<Catalog Name="FX3"><Algorithm Name="Two" ChildIndex="0" BaseIndex="0">
                 <Knob Name="Rate" ID="5"/><Switch Name="Sync A" ID="5"/><Switch Name="Sync B" ID="7"/>
               </Algorithm></Catalog>"#,
        );
        let block = BLOCK_NAMES.iter().position(|b| *b == "FX3").unwrap();
        let places: Vec<u8> = catalog.model(block, 0).unwrap().params.iter().map(|p| p.index).collect();
        assert_eq!(places, [4, 5, 6]);
    }

    #[test]
    fn reads_models_and_controls() {
        let catalog = Catalog::parse(SAMPLE);
        let model = catalog.model(1, 50).expect("model 48 + 2 in FX2");
        assert_eq!(model.name, "Test & Drive");
        assert_eq!(model.params.len(), 4);
        assert_eq!(model.params[0].control, Control::Range { raw_min: 0, raw_max: 100, shown_min: 0.0, shown_max: 100.0 });
        assert_eq!(model.params[1].control, Control::Choice(vec!["I".into(), "II".into()]));
        assert_eq!(model.params[2].control, Control::Switch);
        assert_eq!(model.params[3].control, Control::Range { raw_min: 0, raw_max: 3980, shown_min: 20.0, shown_max: 4000.0 });
        assert_eq!(model.params[3].follows.as_deref(), Some("Sync"));
        assert_eq!(catalog.model(1, 144).unwrap().name, "User 1");
        assert!(catalog.models(0).is_empty());
    }
}
