#[derive(serde::Deserialize, serde::Serialize)]
pub struct Entry {
    at: i64,
    body: String,
}

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(tag = "action", rename_all = "lowercase")]
pub enum ReminderCommand {
    Request,
    Clear,
    Replace { title: String, entries: Vec<Entry> },
}

#[tauri::command]
pub async fn desktop_reminders(app: tauri::AppHandle, request: ReminderCommand) -> Result<&'static str, String> {
    tauri::async_runtime::spawn_blocking(move || apply(app, request))
        .await
        .map_err(|error| error.to_string())?
}

#[cfg(target_os = "macos")]
extern "C" {
    fn HRTAttachReminders();
    fn HRTDesktopReminders(json: *const std::ffi::c_char) -> i32;
}

#[cfg(target_os = "macos")]
pub fn attach() {
    unsafe { HRTAttachReminders() }
}

#[cfg(target_os = "macos")]
fn apply(_: tauri::AppHandle, request: ReminderCommand) -> Result<&'static str, String> {
    let json = serde_json::to_vec(&request).map_err(|e| e.to_string())?;
    let data = std::ffi::CString::new(json).map_err(|e| e.to_string())?;
    Ok(match unsafe { HRTDesktopReminders(data.as_ptr()) } {
        0 => "ok",
        1 => "blocked",
        _ => "failed",
    })
}

#[cfg(windows)]
fn apply(app: tauri::AppHandle, request: ReminderCommand) -> Result<&'static str, String> {
    use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};
    unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.map_err(|e| e.to_string())?;
    let result = win::update(&app.config().identifier, request);
    unsafe { RoUninitialize() };
    result.map_err(|e| e.to_string())
}

#[cfg(not(any(windows, target_os = "macos")))]
fn apply(_: tauri::AppHandle, _: ReminderCommand) -> Result<&'static str, String> {
    Ok("failed")
}

#[cfg(windows)]
mod win {
    use super::ReminderCommand;
    use std::collections::BTreeMap;
    use std::time::{SystemTime, UNIX_EPOCH};
    use windows::{
        core::{w, Interface, Result, HSTRING},
        Data::Xml::Dom::XmlDocument,
        Foundation::{DateTime, IReference, PropertyValue},
        UI::Notifications::{
            NotificationMirroring, NotificationSetting, ScheduledToastNotification, ToastNotification,
            ToastNotificationManager,
        },
        Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ},
    };

    fn xml(title: &str, body: &str) -> Result<XmlDocument> {
        let doc = XmlDocument::new()?;
        doc.LoadXml(&HSTRING::from(
            r#"<toast><visual><binding template="ToastGeneric"><text/><text/></binding></visual></toast>"#,
        ))?;
        let nodes = doc.GetElementsByTagName(&HSTRING::from("text"))?;
        nodes.Item(0)?.SetInnerText(&HSTRING::from(title))?;
        nodes.Item(1)?.SetInnerText(&HSTRING::from(body))?;
        Ok(doc)
    }

    fn instant(seconds: i64) -> DateTime {
        DateTime { UniversalTime: (seconds + 11_644_473_600) * 10_000_000 }
    }

    pub fn update(identifier: &str, request: ReminderCommand) -> Result<&'static str> {
        let id = HSTRING::from(identifier);
        let group = HSTRING::from("dose");
        if matches!(request, ReminderCommand::Request) {
            // The portable executable uses the same notification identity as the MSI shortcut.
            let path = HSTRING::from(format!(r"Software\Classes\AppUserModelId\{identifier}"));
            let name = w!("Oyama's HRT Tracker");
            unsafe {
                RegSetKeyValueW(
                    HKEY_CURRENT_USER, &path, w!("DisplayName"), REG_SZ.0,
                    Some(name.as_ptr().cast()), ((name.len() + 1) * 2) as u32,
                ).ok()?;
            }
        }
        let notifier = ToastNotificationManager::CreateToastNotifierWithId(&id)?;
        let allowed = notifier.Setting()? == NotificationSetting::Enabled;
        if matches!(request, ReminderCommand::Request) {
            if !allowed {
                return Ok("blocked");
            }
            // Windows requires an initial, silent notification before scheduling
            // the first toast for an unpackaged app.
            let tag = HSTRING::from("setup");
            let setup = ToastNotification::CreateToastNotification(&xml("Oyama's HRT Tracker", "")?)?;
            setup.SetGroup(&group)?;
            setup.SetTag(&tag)?;
            setup.SetSuppressPopup(true)?;
            notifier.Show(&setup)?;
            ToastNotificationManager::History()?.RemoveGroupedTagWithId(&tag, &group, &id)?;
            return Ok("ok");
        }

        let clear = matches!(request, ReminderCommand::Clear);
        let mut wanted = BTreeMap::new();
        if let ReminderCommand::Replace { title, entries } = request {
            if allowed {
                let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs() as i64;
                for entry in entries.into_iter().filter(|entry| entry.at > now) {
                    wanted.insert(entry.at, xml(&title, &entry.body)?);
                }
            }
        }
        let pending = notifier.GetScheduledToastNotifications()?;
        for index in 0..pending.Size()? {
            let old = pending.GetAt(index)?;
            if old.Group()? != group {
                continue;
            }
            let at = old.DeliveryTime()?.UniversalTime / 10_000_000 - 11_644_473_600;
            if let Some(doc) = wanted.get(&at) {
                if doc.GetXml()? == old.Content()?.GetXml()? {
                    wanted.remove(&at);
                    continue;
                }
            }
            notifier.RemoveFromSchedule(&old)?;
        }
        if clear || !allowed {
            ToastNotificationManager::History()?.RemoveGroupWithId(&group, &id)?;
            return Ok(if clear { "ok" } else { "blocked" });
        }
        for (at, doc) in wanted {
            let notice = ScheduledToastNotification::CreateScheduledToastNotification(&doc, instant(at))?;
            let tag = HSTRING::from(at.to_string());
            notice.SetId(&tag)?;
            notice.SetGroup(&group)?;
            notice.SetTag(&tag)?;
            notice.SetNotificationMirroring(NotificationMirroring::Disabled)?;
            let expires: IReference<DateTime> = PropertyValue::CreateDateTime(instant(at + 3600))?.cast()?;
            notice.SetExpirationTime(&expires)?;
            notifier.AddToSchedule(&notice)?;
        }
        Ok("ok")
    }
}
