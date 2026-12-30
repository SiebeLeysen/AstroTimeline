//! The native menu bar. Custom items are forwarded to the web view as a "menu" event
//! whose payload is the item id; the standard items (copy, paste, hide, quit, ...)
//! are handled by the system.

use tauri::menu::{AboutMetadata, Menu, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Runtime};

/// Ids the front end listens for; keep in step with `src/services/appMenu.ts`.
const PAGES: [(&str, &str, &str); 5] = [
    ("page:timeline", "Timeline", "CmdOrCtrl+1"),
    ("page:planner", "Planner", "CmdOrCtrl+2"),
    ("page:library", "Library", "CmdOrCtrl+3"),
    ("page:events", "Events", "CmdOrCtrl+4"),
    ("page:equipment", "Equipment", "CmdOrCtrl+5"),
];

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let settings = MenuItemBuilder::with_id("page:settings", "Settings…")
        .accelerator("CmdOrCtrl+,")
        .build(app)?;

    let app_menu = SubmenuBuilder::new(app, "AstroTimeline")
        .item(&PredefinedMenuItem::about(app, None, Some(AboutMetadata::default()))?)
        .separator()
        .item(&settings)
        .separator()
        .item(&PredefinedMenuItem::services(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::hide(app, None)?)
        .item(&PredefinedMenuItem::hide_others(app, None)?)
        .item(&PredefinedMenuItem::show_all(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::quit(app, None)?)
        .build()?;

    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .separator()
        .item(
            &MenuItemBuilder::with_id("search", "Search…")
                .accelerator("CmdOrCtrl+K")
                .build(app)?,
        )
        .build()?;

    let mut view = SubmenuBuilder::new(app, "View");

    for (id, label, accelerator) in PAGES {
        view = view.item(&MenuItemBuilder::with_id(id, label).accelerator(accelerator).build(app)?);
    }

    let view_menu = view
        .separator()
        .item(&PredefinedMenuItem::fullscreen(app, None)?)
        .build()?;

    let window_menu = SubmenuBuilder::new(app, "Window")
        .minimize()
        .item(&PredefinedMenuItem::maximize(app, None)?)
        .separator()
        .close_window()
        .build()?;

    let help_menu = SubmenuBuilder::new(app, "Help")
        .item(&MenuItemBuilder::with_id("report", "Report a Problem…").build(app)?)
        .build()?;

    Menu::with_items(app, &[&app_menu, &edit_menu, &view_menu, &window_menu, &help_menu])
}

pub fn forward<R: Runtime>(app: &AppHandle<R>, id: &str) {
    if id.starts_with("page:") || id == "search" || id == "report" {
        let _ = app.emit("menu", id);
    }
}
