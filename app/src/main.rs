//! HSM Ampero Mini Editor.
//!
//! Options, for development:
//!   --sim <pedal_sim.py> <firmware>   talk to the simulated pedal instead of USB
//!   --tab backup|hsm                  open on another tab
//!   --open <file.hsmbackup>           open a backup file on start
//!   --screenshot <file.ppm>           save a picture of the window and close

// no console window behind the editor on Windows
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod files;
mod ui;
mod worker;

use eframe::egui;
use std::io::Write;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

struct Window {
    app: ui::App,
    screenshot: Option<PathBuf>,
    settled_at: Option<Instant>,
}

impl eframe::App for Window {
    fn logic(&mut self, ctx: &egui::Context, frame: &mut eframe::Frame) {
        self.app.logic(ctx, frame);
        let Some(path) = self.screenshot.clone() else { return };
        ctx.request_repaint();
        if !self.app.settled() {
            return;
        }
        let since = *self.settled_at.get_or_insert_with(Instant::now);
        if since.elapsed().as_millis() > 800 {
            self.screenshot = None;
            let close = ctx.clone();
            ctx.request_screenshot(move |image| {
                if let Err(e) = save_ppm(&path, &image) {
                    eprintln!("screenshot: {e}");
                }
                close.send_viewport_cmd(egui::ViewportCommand::Close);
            });
        }
    }

    fn ui(&mut self, ui: &mut egui::Ui, frame: &mut eframe::Frame) {
        self.app.ui(ui, frame);
    }
}

fn save_ppm(path: &std::path::Path, image: &Arc<egui::ColorImage>) -> std::io::Result<()> {
    let mut file = std::io::BufWriter::new(std::fs::File::create(path)?);
    write!(file, "P6\n{} {}\n255\n", image.width(), image.height())?;
    for pixel in image.pixels() {
        file.write_all(&[pixel.r(), pixel.g(), pixel.b()])?;
    }
    file.flush()
}

fn main() -> eframe::Result {
    let mut link = worker::Link::Usb;
    let mut tab = ui::Tab::Presets;
    let mut screenshot = None;
    let mut open = None;
    let mut args = std::env::args_os().skip(1);
    while let Some(arg) = args.next() {
        match arg.to_str() {
            Some("--sim") => {
                if let (Some(script), Some(firmware)) = (args.next(), args.next()) {
                    link = worker::Link::Simulator { script: script.into(), firmware: firmware.into() };
                }
            }
            Some("--tab") => match args.next().and_then(|v| v.into_string().ok()).as_deref() {
                Some("backup") => tab = ui::Tab::Backup,
                Some("hsm") => tab = ui::Tab::Hsm,
                _ => {}
            },
            Some("--open") => open = args.next().map(PathBuf::from),
            Some("--screenshot") => screenshot = args.next().map(PathBuf::from),
            _ => {}
        }
    }
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_title("HSM Ampero Mini Editor")
            .with_inner_size([1180.0, 760.0])
            .with_min_inner_size([980.0, 620.0]),
        ..Default::default()
    };
    eframe::run_native(
        "HSM Ampero Mini Editor",
        options,
        Box::new(move |context| {
            context.egui_ctx.set_theme(egui::Theme::Dark);
            let waker = context.egui_ctx.clone();
            let pedal = worker::spawn(link, move || waker.request_repaint());
            let mut app = ui::App::new(pedal, tab);
            if let Some(path) = open {
                app.open_backup(path);
            }
            Ok(Box::new(Window { app, screenshot, settled_at: None }))
        }),
    )
}
