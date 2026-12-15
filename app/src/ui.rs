//! The window.

use crate::files;
use crate::worker::{Edit, Event, Handle, HsmState, Request};
use eframe::egui::{self, Color32, RichText};
use hsm_proto::backup::Backup;
use hsm_proto::catalog::{Catalog, Control, Param};
use hsm_proto::names::UserNames;
use hsm_proto::hsm::{self, Choice, Info, SceneAction, Scenes};
use hsm_proto::preset::{Preset, BLOCKS, BLOCK_NAMES, NAME_CHARS};
use hsm_proto::{patch_label, Bank, PATCHES};
use std::path::PathBuf;
use std::sync::atomic::Ordering;

const ACCENT: Color32 = Color32::from_rgb(230, 126, 34);
const GOOD: Color32 = Color32::from_rgb(88, 190, 120);
const BAD: Color32 = Color32::from_rgb(230, 90, 80);

/// One colour per block, so the chain reads at a glance.
const BLOCK_COLOURS: [Color32; BLOCKS] = [
    Color32::from_rgb(52, 120, 190),
    Color32::from_rgb(190, 110, 40),
    Color32::from_rgb(180, 60, 60),
    Color32::from_rgb(110, 110, 125),
    Color32::from_rgb(140, 95, 60),
    Color32::from_rgb(60, 140, 90),
    Color32::from_rgb(130, 80, 180),
    Color32::from_rgb(40, 140, 150),
    Color32::from_rgb(70, 90, 180),
];

#[derive(Clone, Copy, PartialEq)]
pub enum Tab {
    Presets,
    Backup,
    Hsm,
}

struct Current {
    preset: Preset,
    bank: Bank,
    patch: u8,
}

/// Something that loses data waits for a second click.
enum Confirm {
    Select(Bank, u8),
    Overwrite(u8),
    Import(Vec<Preset>),
}

pub struct App {
    pedal: Handle,
    catalog: Catalog,
    pub tab: Tab,
    connected: bool,
    connecting: bool,
    current: Option<Current>,
    unsaved: bool,
    block: usize,
    bank_shown: Bank,
    names: [Vec<Option<String>>; 2],
    factory_asked: bool,
    name_field: String,
    name_focused: bool,
    save_slot: u8,
    progress: Option<(&'static str, usize, usize)>,
    message: Option<(String, Color32)>,
    confirm: Option<Confirm>,
    backups: Vec<PathBuf>,
    loaded: Option<(PathBuf, Backup)>,
    chosen: Vec<bool>,
    /// What HSM STUDIO said about itself; `None` on other firmware.
    hsm: Option<Info>,
    state: Option<HsmState>,
    scenes: Option<Scenes>,
    /// The pedal's own names for its IR and clone slots.
    user: UserNames,
}

impl App {
    pub fn new(pedal: Handle, tab: Tab) -> App {
        let _ = pedal.requests.send(Request::Connect);
        App {
            pedal,
            catalog: files::load_catalog(),
            tab,
            connected: false,
            connecting: true,
            current: None,
            unsaved: false,
            block: 2,
            bank_shown: Bank::User,
            names: [vec![None; 99], vec![None; 99]],
            factory_asked: false,
            name_field: String::new(),
            name_focused: false,
            save_slot: 0,
            progress: None,
            message: None,
            confirm: None,
            backups: files::backups(),
            loaded: None,
            chosen: vec![false; 99],
            hsm: None,
            state: None,
            scenes: None,
            user: UserNames::default(),
        }
    }

    /// Everything on screen has arrived (used to take screenshots).
    pub fn settled(&self) -> bool {
        self.current.is_some()
            && self.names[Bank::User as usize].iter().all(Option::is_some)
            && (self.hsm.is_none() || self.state.is_some())
    }

    fn send(&self, request: Request) {
        let _ = self.pedal.requests.send(request);
    }

    fn edit(&mut self, edit: Edit) {
        self.unsaved = true;
        self.send(Request::Edit(edit));
    }

    fn busy(&self) -> bool {
        self.progress.is_some()
    }

    fn receive(&mut self) {
        while let Ok(event) = self.pedal.events.try_recv() {
            match event {
                Event::Connected(info) => {
                    self.hsm = info;
                    if info.is_none() && self.tab == Tab::Hsm {
                        self.tab = Tab::Presets;
                    }
                    self.connected = true;
                    self.connecting = false;
                    self.message = None;
                }
                Event::Disconnected(why) => {
                    self.connected = false;
                    self.connecting = false;
                    self.current = None;
                    self.progress = None;
                    self.confirm = None;
                    self.unsaved = false;
                    self.factory_asked = false;
                    self.names = [vec![None; 99], vec![None; 99]];
                    self.hsm = None;
                    self.state = None;
                    self.scenes = None;
                    self.message = Some((why, BAD));
                }
                Event::Current(preset, bank, patch) => {
                    let moved = self.current.as_ref().is_none_or(|c| (c.bank, c.patch) != (bank, patch));
                    if moved {
                        self.unsaved = false;
                        self.bank_shown = bank;
                        if bank == Bank::User {
                            self.save_slot = patch;
                        }
                    }
                    // do not type over the user
                    if moved || !self.name_focused {
                        self.name_field = preset.name();
                    }
                    self.current = Some(Current { preset: *preset, bank, patch });
                }
                Event::Hsm(state) => self.state = Some(*state),
                // the worker writes the file and reports `Done` instead
                Event::Backup(..) => {}
                // asked for by the web editor only
                Event::Copied(..) | Event::Exported(..) => {}
                Event::Scenes(scenes) => self.scenes = Some(scenes),
                Event::UserNames(names) => self.user = *names,
                Event::Name(bank, patch, name) => {
                    self.names[bank as usize][usize::from(patch)] = Some(name);
                }
                Event::Saved(patch) => {
                    self.unsaved = false;
                    self.message = Some((format!("Saved to {}", patch_label(Bank::User, patch)), GOOD));
                    // saving into another slot leaves the pedal where it was
                    if self.current.as_ref().is_some_and(|c| (c.bank, c.patch) != (Bank::User, patch)) {
                        self.send(Request::Select(Bank::User, patch));
                    }
                }
                Event::Progress(what, done, total) => self.progress = Some((what, done, total)),
                Event::Done(result) => {
                    self.progress = None;
                    self.backups = files::backups();
                    self.message = Some(match result {
                        Ok(text) => (text, GOOD),
                        Err(text) => (text, BAD),
                    });
                }
            }
        }
    }

    fn dropped_files(&mut self, ctx: &egui::Context) {
        let dropped: Vec<PathBuf> =
            ctx.input(|i| i.raw.dropped_files.iter().map(|f| f.path().to_path_buf()).collect());
        for path in dropped {
            if path.extension().is_some_and(|e| e.eq_ignore_ascii_case("xml")) {
                match files::adopt_catalog(&path) {
                    Ok(catalog) => {
                        self.catalog = catalog;
                        self.message = Some(("Effect names loaded".into(), GOOD));
                    }
                    Err(why) => self.message = Some((why, BAD)),
                }
            } else {
                self.tab = Tab::Backup;
                self.open_backup(path);
            }
        }
    }

    pub fn open_backup(&mut self, path: PathBuf) {
        let parsed = std::fs::read_to_string(&path)
            .map_err(|e| e.to_string())
            .and_then(|text| Backup::from_text(&text));
        match parsed {
            Ok(backup) => {
                self.chosen = vec![false; 99];
                self.loaded = Some((path, backup));
                self.message = None;
            }
            Err(why) => self.message = Some((why, BAD)),
        }
    }

    fn top_bar(&mut self, ui: &mut egui::Ui) {
        ui.horizontal(|ui| {
            ui.label(RichText::new("HSM").strong().size(18.0).color(ACCENT));
            ui.label(RichText::new("Ampero Mini Editor").size(18.0));
            ui.separator();
            ui.selectable_value(&mut self.tab, Tab::Presets, "Presets");
            if ui.selectable_value(&mut self.tab, Tab::Backup, "Backup & import").clicked() {
                self.rename();
            }
            if self.hsm.is_some() {
                let tab = ui.selectable_value(&mut self.tab, Tab::Hsm, RichText::new("HSM STUDIO").color(ACCENT));
                if tab.clicked() {
                    self.rename();
                    // the pedal's own screens may have changed something
                    self.send(Request::ReadHsm);
                }
            }
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if self.connected {
                    ui.colored_label(GOOD, "● Connected");
                } else if self.connecting {
                    ui.spinner();
                    ui.label("Connecting…");
                } else {
                    if ui.button("Connect").clicked() {
                        self.connecting = true;
                        self.message = None;
                        self.send(Request::Connect);
                    }
                    ui.colored_label(BAD, "● Not connected");
                }
            });
        });
    }

    fn status_bar(&mut self, ui: &mut egui::Ui) {
        ui.horizontal(|ui| {
            if let Some((what, done, total)) = self.progress {
                let fraction = done as f32 / total.max(1) as f32;
                ui.add(egui::ProgressBar::new(fraction).desired_width(260.0).text(format!("{what}: {done}/{total}")));
                if ui.button("Cancel").clicked() {
                    self.pedal.cancel.store(true, Ordering::Relaxed);
                }
            } else if let Some((text, colour)) = &self.message {
                ui.colored_label(*colour, text);
            } else {
                ui.weak("Close the official Ampero Editor while using this one.");
            }
        });
    }

    fn preset_list(&mut self, ui: &mut egui::Ui) {
        ui.horizontal(|ui| {
            ui.selectable_value(&mut self.bank_shown, Bank::User, "User");
            ui.selectable_value(&mut self.bank_shown, Bank::Factory, "Factory");
        });
        if self.bank_shown == Bank::Factory && !self.factory_asked && self.connected {
            self.factory_asked = true;
            self.send(Request::Names(Bank::Factory));
        }
        ui.separator();
        let bank = self.bank_shown;
        let mut wanted = None;
        egui::ScrollArea::vertical().auto_shrink(false).show(ui, |ui| {
            for patch in 0..PATCHES {
                let name = self.names[bank as usize][usize::from(patch)].as_deref().unwrap_or("…");
                let selected = self.current.as_ref().is_some_and(|c| (c.bank, c.patch) == (bank, patch));
                let text = RichText::new(format!("{}  {name}", patch_label(bank, patch))).monospace();
                let row = egui::Button::selectable(selected, text).truncate();
                if ui.add(row).clicked() && !selected {
                    wanted = Some(patch);
                }
            }
        });
        if let Some(patch) = wanted.filter(|_| self.connected && !self.busy()) {
            // a name still being typed belongs to the preset we are leaving
            self.rename();
            if self.unsaved {
                self.confirm = Some(Confirm::Select(bank, patch));
            } else {
                self.send(Request::Select(bank, patch));
            }
        }
    }

    fn editor(&mut self, ui: &mut egui::Ui) {
        if self.current.is_none() {
            ui.add_space(60.0);
            ui.vertical_centered(|ui| {
                ui.label(if self.connecting {
                    "Looking for the pedal…"
                } else {
                    "Plug the Ampero Mini into USB and click Connect."
                });
            });
            return;
        }
        ui.add_enabled_ui(!self.busy(), |ui| {
            self.preset_header(ui);
            ui.separator();
            if self.scenes.is_some() {
                self.scene_bar(ui);
                ui.separator();
            }
            self.chain(ui);
            ui.separator();
            self.block_editor(ui);
        });
    }

    fn preset_header(&mut self, ui: &mut egui::Ui) {
        let Some(current) = &self.current else { return };
        let (bank, patch) = (current.bank, current.patch);
        let (mut volume, mut bpm) = (current.preset.volume(), current.preset.bpm().clamp(40, 250) as u16);
        ui.horizontal(|ui| {
            ui.label(RichText::new(patch_label(bank, patch)).monospace().size(26.0).color(ACCENT));
            let field = egui::TextEdit::singleline(&mut self.name_field)
                .char_limit(NAME_CHARS)
                .desired_width(200.0)
                .font(egui::TextStyle::Heading);
            let response = ui.add(field);
            self.name_focused = response.has_focus();
            if response.lost_focus() {
                self.rename();
            }
            if self.unsaved {
                ui.colored_label(ACCENT, "● unsaved");
            }
        });
        ui.horizontal(|ui| {
            ui.label("Volume");
            if ui.add(egui::Slider::new(&mut volume, 0..=99)).changed() {
                if let Some(c) = &mut self.current {
                    c.preset.set_volume(volume);
                }
                self.edit(Edit::Volume(volume));
            }
            ui.add_space(12.0);
            ui.label("BPM");
            if ui.add(egui::DragValue::new(&mut bpm).range(40..=250)).changed() {
                if let Some(c) = &mut self.current {
                    c.preset.set_bpm(u32::from(bpm));
                }
                self.edit(Edit::Tempo(bpm));
            }
            ui.add_space(12.0);
            ui.separator();
            ui.label("Save to");
            ui.add(
                egui::DragValue::new(&mut self.save_slot)
                    .range(0..=PATCHES - 1)
                    .speed(0.2)
                    .custom_formatter(|v, _| patch_label(Bank::User, v as u8)),
            );
            let target = self.names[Bank::User as usize][usize::from(self.save_slot)].clone();
            ui.weak(target.unwrap_or_default());
            if ui.button(RichText::new("Save").strong()).clicked() {
                if (bank, patch) == (Bank::User, self.save_slot) {
                    self.send(Request::Save(self.save_slot));
                } else {
                    self.confirm = Some(Confirm::Overwrite(self.save_slot));
                }
            }
        });
    }

    fn rename(&mut self) {
        let Some(current) = &mut self.current else { return };
        let name = hsm_proto::preset::clean_name(&self.name_field);
        if name != current.preset.name() {
            let (bank, patch) = (current.bank, current.patch);
            current.preset.set_name(&name);
            self.edit(Edit::Name(bank, patch, name));
        }
    }

    fn model_name(&self, block: usize, code: u16) -> String {
        match self.catalog.model(block, code) {
            Some(model) => self.user.label(block, model),
            None => format!("#{code}"),
        }
    }

    /// The nine blocks in the order the sound goes through them.
    fn chain(&mut self, ui: &mut egui::Ui) {
        let Some(current) = &self.current else { return };
        let preset = current.preset.clone();
        let (bank, patch) = (current.bank, current.patch);
        let order = preset.chain().unwrap_or(std::array::from_fn(|i| i as u8));
        let width = ((ui.available_width() - 8.0 * ui.spacing().item_spacing.x) / 9.0).floor();
        let mut toggle = None;
        ui.horizontal(|ui| {
            for &b in &order {
                let block = usize::from(b);
                let on = preset.block_on(block);
                let fill = if on { BLOCK_COLOURS[block] } else { Color32::from_gray(45) };
                let ink = if on { Color32::WHITE } else { Color32::from_gray(140) };
                let model = self.model_name(block, preset.model(block));
                ui.vertical(|ui| {
                    ui.set_width(width);
                    let label = RichText::new(format!("{}\n{model}", BLOCK_NAMES[block])).color(ink).size(12.0);
                    let mut button = egui::Button::new(label)
                        .fill(fill)
                        .wrap()
                        .min_size(egui::vec2(width, 68.0));
                    if block == self.block {
                        button = button.stroke(egui::Stroke::new(3.0, Color32::WHITE));
                    }
                    if ui.add(button).clicked() {
                        self.block = block;
                    }
                    if ui.add_sized([width, 22.0], egui::Button::new(if on { "ON" } else { "off" })).clicked() {
                        toggle = Some((block, !on));
                    }
                });
            }
        });
        if let Some((block, on)) = toggle {
            if let Some(c) = &mut self.current {
                c.preset.set_block_on(block, on);
            }
            self.edit(Edit::Power(block, on));
        }
        let at = order.iter().position(|&b| usize::from(b) == self.block).unwrap_or(0);
        let mut swap = None;
        ui.horizontal(|ui| {
            ui.weak("Order:");
            if ui.add_enabled(at > 0, egui::Button::new("◀ move")).clicked() {
                swap = Some(at - 1);
            }
            if ui.add_enabled(at + 1 < BLOCKS, egui::Button::new("move ▶")).clicked() {
                swap = Some(at + 1);
            }
        });
        if let Some(other) = swap {
            let mut order = order;
            order.swap(at, other);
            if let Some(c) = &mut self.current {
                c.preset.set_chain(&order);
            }
            self.edit(Edit::Chain(bank, patch, order));
        }
    }

    fn block_editor(&mut self, ui: &mut egui::Ui) {
        let Some(current) = &self.current else { return };
        let block = self.block;
        let code = current.preset.model(block);
        let preset = current.preset.clone();
        let model = self.catalog.model(block, code).cloned();
        let mut new_model = None;
        ui.horizontal(|ui| {
            ui.label(RichText::new(BLOCK_NAMES[block]).strong().size(20.0).color(BLOCK_COLOURS[block]));
            egui::ComboBox::from_id_salt("model")
                .width(260.0)
                .height(420.0)
                .selected_text(self.model_name(block, code))
                .show_ui(ui, |ui| {
                    for m in self.catalog.models(block) {
                        let label = self.user.label(block, m);
                        if ui.selectable_label(m.code == code, label).clicked() && m.code != code {
                            new_model = Some(m.code);
                        }
                    }
                });
        });
        if let Some(code) = new_model {
            self.edit(Edit::Model(block, code));
        }
        let Some(model) = model else {
            if self.catalog.is_empty() {
                ui.label(
                    "Effect names and controls come from the official Ampero Editor. Install it, \
                     or drop its algorithm_50.xml on this window.",
                );
            }
            return;
        };
        ui.add_space(6.0);
        let mut change = None;
        egui::ScrollArea::vertical().auto_shrink(false).show(ui, |ui| {
            egui::Grid::new("params").num_columns(2).spacing([16.0, 8.0]).show(ui, |ui| {
                for param in &model.params {
                    let index = usize::from(param.index);
                    let value = preset.param(block, index);
                    ui.label(&param.name);
                    // a value tied to the tap tempo is not a plain number any more
                    let tied = param.follows.as_ref().is_some_and(|name| {
                        model
                            .params
                            .iter()
                            .any(|p| &p.name == name && preset.param(block, usize::from(p.index)) != 0)
                    });
                    if tied {
                        ui.weak("follows the tap tempo");
                    } else if let Some(new) = control(ui, param, value) {
                        change = Some((param.index, new));
                    }
                    ui.end_row();
                }
            });
        });
        if let Some((index, value)) = change {
            if let Some(c) = &mut self.current {
                c.preset.set_param(block, usize::from(index), value);
            }
            self.edit(Edit::Param { block, code, index, value });
        }
    }

    fn backup_tab(&mut self, ui: &mut egui::Ui) {
        ui.add_enabled_ui(!self.busy(), |ui| {
            ui.heading("Backup");
            ui.label("Saves the 99 user presets to the folder \"HSM Ampero Backups\" in your Documents.")
                .on_hover_text(files::backup_folder().display().to_string());
            if ui.add_enabled(self.connected, egui::Button::new("Back up now")).clicked() {
                self.progress = Some(("Reading presets", 0, 99));
                self.message = None;
                self.send(Request::Backup(files::new_backup_path()));
            }
            ui.weak(if self.hsm.is_some_and(|i| i.scenes()) {
                "The scenes of your presets are included. The pedal's global settings are not."
            } else {
                "Scenes can only be backed up with HSM STUDIO 1.1 or later."
            });
            ui.add_space(12.0);
            ui.separator();
            ui.heading("Import");
            ui.label("Pick a backup below, or drop a .hsmbackup file on this window.");
            let mut open = None;
            ui.horizontal_wrapped(|ui| {
                for path in self.backups.iter().take(12) {
                    let name = path.file_stem().and_then(|n| n.to_str()).unwrap_or("?");
                    let selected = self.loaded.as_ref().is_some_and(|(p, _)| p == path);
                    if ui.selectable_label(selected, name).clicked() {
                        open = Some(path.clone());
                    }
                }
                if self.backups.is_empty() {
                    ui.weak("No backups yet.");
                }
            });
            if let Some(path) = open {
                self.open_backup(path);
            }
            self.import_list(ui);
        });
    }

    fn import_list(&mut self, ui: &mut egui::Ui) {
        let Some((_, backup)) = &self.loaded else { return };
        ui.add_space(8.0);
        let count = self.chosen.iter().filter(|c| **c).count();
        let mut start = false;
        ui.horizontal(|ui| {
            if ui.button("All").clicked() {
                for p in &backup.presets {
                    self.chosen[usize::from(p.patch())] = true;
                }
            }
            if ui.button("None").clicked() {
                self.chosen.fill(false);
            }
            let button = egui::Button::new(format!("Import {count} selected"));
            start = ui.add_enabled(self.connected && count > 0, button).clicked();
        });
        egui::ScrollArea::vertical().auto_shrink(false).show(ui, |ui| {
            ui.columns(3, |columns| {
                let third = backup.presets.len().div_ceil(3).max(1);
                for (i, preset) in backup.presets.iter().enumerate() {
                    let slot = usize::from(preset.patch());
                    let text = RichText::new(format!("{}  {}", preset.label(), preset.name())).monospace();
                    columns[(i / third).min(2)].checkbox(&mut self.chosen[slot], text);
                }
            });
        });
        if start {
            let presets: Vec<Preset> = backup
                .presets
                .iter()
                .filter(|p| self.chosen[usize::from(p.patch())])
                .cloned()
                .collect();
            self.confirm = Some(Confirm::Import(presets));
        }
    }

    fn confirm_dialog(&mut self, ctx: &egui::Context) {
        let Some(confirm) = &self.confirm else { return };
        let unsaved = if self.unsaved { "\n\nUnsaved changes to the preset in use are lost." } else { "" };
        let (title, text, action) = match confirm {
            Confirm::Select(bank, patch) => (
                "Discard changes?",
                format!("The changes to this preset are not saved. Switch to {}?", patch_label(*bank, *patch)),
                "Discard and switch",
            ),
            Confirm::Overwrite(patch) => (
                "Replace preset?",
                format!(
                    "{} \"{}\" will be replaced.",
                    patch_label(Bank::User, *patch),
                    self.names[Bank::User as usize][usize::from(*patch)].as_deref().unwrap_or("")
                ),
                "Replace",
            ),
            Confirm::Import(presets) => {
                let scenes = if self.hsm.is_some_and(|i| i.scenes()) {
                    "Each one gets the scenes it has in the file; presets without scenes there end \
                     up without scenes."
                } else {
                    "With HSM STUDIO 1.0, the scenes of those presets are erased: only version 1.1 \
                     or later can put them back."
                };
                (
                    "Import presets?",
                    format!(
                        "{} user presets on the pedal will be replaced by the ones in the file.\n\n\
                         {scenes}{unsaved}",
                        presets.len()
                    ),
                    "Replace them",
                )
            }
        };
        let mut yes = false;
        let mut close = false;
        egui::Modal::new(egui::Id::unique("confirm")).show(ctx, |ui| {
            ui.set_max_width(380.0);
            ui.heading(title);
            ui.label(text);
            ui.add_space(10.0);
            ui.horizontal(|ui| {
                yes = ui.button(action).clicked();
                close = ui.button("Cancel").clicked();
            });
        });
        if yes {
            match self.confirm.take() {
                Some(Confirm::Select(bank, patch)) => {
                    self.unsaved = false;
                    self.send(Request::Select(bank, patch));
                }
                Some(Confirm::Overwrite(patch)) => self.send(Request::Save(patch)),
                Some(Confirm::Import(presets)) => {
                    self.progress = Some(("Importing presets", 0, presets.len()));
                    self.message = None;
                    self.unsaved = false;
                    let scenes = self.loaded.as_ref().map(|(_, b)| b.scenes.clone()).unwrap_or_default();
                    self.send(Request::Restore(presets, scenes));
                }
                None => {}
            }
        } else if close {
            self.confirm = None;
        }
    }
}

const LED_COLOURS: [&str; 7] = ["Red", "Green", "Blue", "Yellow", "Cyan", "Purple", "White"];
const LED_LEVELS: [&str; 4] = ["Pulse 1", "Pulse 2", "Static", "Blink"];
const HOLD: [&str; 4] = ["Tap tempo", "CTRL 1", "CTRL 2", "CTRL 3"];
const JACK: [&str; 5] = ["EXP pedal", "Single FS", "Dual FS", "LATCH switch as FS3", "LATCH switch as FS4"];

/// A labelled drop down; returns the index picked, if it changed.
fn pick<S: AsRef<str>>(ui: &mut egui::Ui, label: &str, items: &[S], value: u8) -> Option<u8> {
    let mut picked = None;
    ui.label(label);
    let shown = items.get(usize::from(value)).map_or_else(|| value.to_string(), |s| s.as_ref().to_string());
    egui::ComboBox::from_id_salt(("pick", label))
        .width(170.0)
        .selected_text(shown)
        .show_ui(ui, |ui| {
            for (i, item) in items.iter().enumerate() {
                if ui.selectable_label(i == usize::from(value), item.as_ref()).clicked() {
                    picked = Some(i as u8);
                }
            }
        });
    ui.end_row();
    picked.filter(|p| *p != value)
}

impl App {
    /// The scenes of HSM STUDIO, above the chain.
    fn scene_bar(&mut self, ui: &mut egui::Ui) {
        let Some(scenes) = self.scenes else { return };
        let current = usize::from(scenes.current);
        let mut action = None;
        ui.horizontal(|ui| {
            ui.label("Scenes");
            for n in 0..hsm::SCENES {
                let exists = scenes.exists(n);
                let [r, g, b] = scenes.colour(n);
                let styled = exists && scenes.has_record;
                let fill = if styled { Color32::from_rgb(r, g, b) } else { Color32::from_gray(45) };
                let ink = if styled { Color32::BLACK } else { Color32::from_gray(if exists { 220 } else { 140 }) };
                let name = match usize::from(scenes.names[n]) {
                    0 => hsm::SCENE_TITLES[n],
                    i => hsm::SCENE_NAMES[(i - 1).min(hsm::SCENE_NAMES.len() - 1)],
                };
                let text = if exists { name.to_string() } else { format!("+ {name}") };
                let mut button = egui::Button::new(RichText::new(text).color(ink).strong())
                    .fill(fill)
                    .min_size(egui::vec2(104.0, 30.0));
                if n == current {
                    button = button.stroke(egui::Stroke::new(3.0, Color32::WHITE));
                }
                let hint = if exists { "Go to this scene" } else { "Create it as a copy of the scene in use" };
                if ui.add(button).on_hover_text(hint).clicked() && n != current {
                    action = Some(SceneAction::Go(n as u8));
                }
            }
        });
        ui.horizontal(|ui| {
            ui.weak(format!("Editing {}:", hsm::SCENE_TITLES[current]));
            let names: Vec<&str> = std::iter::once("No name").chain(hsm::SCENE_NAMES).collect();
            let colours: Vec<&str> =
                std::iter::once("Own colour").chain(hsm::SCENE_COLOURS.map(|c| c.0)).collect();
            egui::Grid::new("scene").num_columns(2).show(ui, |ui| {
                if let Some(name) = pick(ui, "Name", &names, scenes.names[current]) {
                    action = Some(SceneAction::Name(current as u8, name));
                }
            });
            egui::Grid::new("scene colour").num_columns(2).show(ui, |ui| {
                if let Some(colour) = pick(ui, "Colour", &colours, scenes.colours[current]) {
                    action = Some(SceneAction::Colour(current as u8, colour));
                }
            });
            if scenes.has_record {
                ui.menu_button("Copy to…", |ui| {
                    for n in (0..hsm::SCENES).filter(|n| *n != current) {
                        if ui.button(hsm::SCENE_TITLES[n]).clicked() {
                            action = Some(SceneAction::Copy(current as u8, n as u8));
                            ui.close();
                        }
                    }
                });
            }
            if current > 0 && ui.button("Remove scene").clicked() {
                action = Some(SceneAction::Remove(current as u8));
            }
        });
        if let Some(action) = action {
            // going to a scene that exists changes nothing that SAVE would keep
            if !matches!(action, SceneAction::Go(n) if scenes.exists(usize::from(n))) {
                self.unsaved = true;
            }
            self.send(Request::Scene(action));
        }
    }

    fn hsm_tab(&mut self, ui: &mut egui::Ui) {
        let Some(mut state) = self.state.clone() else {
            ui.spinner();
            return;
        };
        let mut request = None;
        ui.add_enabled_ui(!self.busy(), |ui| {
            egui::ScrollArea::vertical().auto_shrink(false).show(ui, |ui| {
                ui.columns(2, |columns| {
                    hsm_switches(&mut columns[0], &state, &mut request);
                    hsm_looks(&mut columns[1], &mut state, &mut request);
                });
            });
        });
        if let Some(request) = request {
            // show the new value at once; the pedal's answer confirms it
            if let Request::HsmSet(which, value) = request {
                state.settings.set(which, value);
            }
            self.state = Some(state);
            self.send(request);
        }
    }
}

fn hsm_switches(ui: &mut egui::Ui, state: &HsmState, request: &mut Option<Request>) {
    let get = |which| state.settings.get(which);
    let mut set = |which, value| *request = Some(Request::HsmSet(which, value));
    let jack = get(Choice::Jack);

    ui.heading("Footswitches");
    egui::Grid::new("jack").num_columns(2).spacing([16.0, 8.0]).show(ui, |ui| {
        if let Some(v) = pick(ui, "EXP / FS jack", &JACK, jack) {
            set(Choice::Jack, v);
        }
        if jack >= 3 {
            let (which, label) = if jack == 3 {
                (Choice::Fs3Function, "LATCH does")
            } else {
                (Choice::Fs4Function, "LATCH does")
            };
            if let Some(v) = pick(ui, label, &state.functions, get(which)) {
                set(which, v);
            }
        }
        ui.label("SCENE SWITCH");
        let mut on = get(Choice::SceneSwitch) != 0;
        let text = "footswitches go straight to scenes";
        if ui.add_enabled(jack != 0, egui::Checkbox::new(&mut on, text)).changed() {
            set(Choice::SceneSwitch, u8::from(on));
        }
        ui.end_row();
        // only one external switch: it needs to know which scene is its own
        if on && jack != 0 && jack != 2 {
            if let Some(v) = pick(ui, "SCENE TAP", &["Scene 3", "Scene 4"], get(Choice::SceneTap)) {
                set(Choice::SceneTap, v);
            }
        }
        if let Some(v) = pick(ui, "FS2 HOLD", &HOLD, get(Choice::Fs2Hold)) {
            set(Choice::Fs2Hold, v);
        }
        if let Some(v) = pick(ui, "Tap tempo", &["Each preset's own", "GLOBAL, one for all"], get(Choice::GlobalTap)) {
            set(Choice::GlobalTap, v);
        }
    });
    ui.add_space(12.0);
    ui.heading("LEDs");
    egui::Grid::new("leds").num_columns(2).spacing([16.0, 8.0]).show(ui, |ui| {
        for (label, which, items) in [
            ("FS1 LED", Choice::Fs1Colour, &LED_COLOURS[..]),
            ("FS2 LED", Choice::Fs2Colour, &LED_COLOURS[..]),
            ("GLOBAL LED", Choice::IdleColour, &LED_COLOURS[..]),
            ("ACTIVE LED", Choice::ActiveLed, &LED_LEVELS[..]),
            ("TAP LED", Choice::TapLed, &LED_LEVELS[..]),
        ] {
            if let Some(v) = pick(ui, label, items, get(which)) {
                set(which, v);
            }
        }
    });
}

fn hsm_looks(ui: &mut egui::Ui, state: &mut HsmState, request: &mut Option<Request>) {
    ui.heading("Screen");
    egui::Grid::new("screen").num_columns(2).spacing([16.0, 8.0]).show(ui, |ui| {
        if let Some(v) = pick(ui, "Theme", &state.themes, state.theme) {
            state.theme = v;
            *request = Some(Request::Theme(v));
        }
    });
    ui.add_space(12.0);
    ui.heading("Global EQ");
    if ui.checkbox(&mut state.eq.on, "On").changed() {
        *request = Some(Request::EqSet(None, u16::from(state.eq.on)));
    }
    egui::Grid::new("eq").num_columns(2).spacing([16.0, 8.0]).show(ui, |ui| {
        for (i, band) in state.eq.bands.iter_mut().enumerate() {
            ui.label(hsm::EQ_NAMES[i]);
            let slider = egui::Slider::new(&mut band.value, band.min..=band.max)
                .custom_formatter(move |raw, _| hsm::eq_text(i, raw))
                .custom_parser(|_| None);
            if ui.add(slider).changed() {
                *request = Some(Request::EqSet(Some(i), band.value));
            }
            ui.end_row();
        }
    });
    ui.weak("Switch the global EQ off before installing another firmware.");
}

/// The widget for one parameter; returns the new raw value if the user changed it.
fn control(ui: &mut egui::Ui, param: &Param, value: u16) -> Option<u16> {
    match &param.control {
        Control::Switch => {
            let mut on = value != 0;
            ui.checkbox(&mut on, "").changed().then_some(u16::from(on))
        }
        Control::Choice(items) => {
            let mut chosen = None;
            let shown = items.get(usize::from(value)).cloned().unwrap_or_else(|| value.to_string());
            egui::ComboBox::from_id_salt(("choice", param.index))
                .selected_text(shown)
                .show_ui(ui, |ui| {
                    for (i, item) in items.iter().enumerate() {
                        if ui.selectable_label(i == usize::from(value), item).clicked() {
                            chosen = Some(i as u16);
                        }
                    }
                });
            chosen.filter(|c| *c != value)
        }
        Control::Range { raw_min, raw_max, shown_min, shown_max } => {
            let (raw_min, raw_max, shown_min, shown_max) = (*raw_min, *raw_max, *shown_min, *shown_max);
            let span = f32::from(raw_max.saturating_sub(raw_min)).max(1.0);
            let step = (shown_max - shown_min) / span;
            let decimals = if step.fract().abs() > 0.001 { 1 } else { 0 };
            let mut new = value.clamp(raw_min, raw_max);
            let slider = egui::Slider::new(&mut new, raw_min..=raw_max)
                .custom_formatter(move |raw, _| {
                    let shown = shown_min + (raw as f32 - f32::from(raw_min)) * step;
                    format!("{shown:.decimals$}")
                })
                .custom_parser(move |text| {
                    let shown: f32 = text.trim().parse().ok()?;
                    Some(f64::from((shown - shown_min) / step) + f64::from(raw_min))
                });
            ui.add(slider).changed().then_some(new)
        }
    }
}

impl eframe::App for App {
    fn logic(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        self.receive();
        self.dropped_files(ctx);
    }

    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        egui::Panel::top("top").show(ui, |ui| {
            ui.add_space(4.0);
            self.top_bar(ui);
            ui.add_space(4.0);
        });
        egui::Panel::bottom("status").show(ui, |ui| self.status_bar(ui));
        if self.tab == Tab::Presets {
            egui::Panel::left("presets").default_size(220.0).show(ui, |ui| self.preset_list(ui));
        }
        egui::CentralPanel::default().show(ui, |ui| match self.tab {
            Tab::Presets => self.editor(ui),
            Tab::Backup => self.backup_tab(ui),
            Tab::Hsm => self.hsm_tab(ui),
        });
        let ctx = ui.ctx().clone();
        self.confirm_dialog(&ctx);
    }
}
