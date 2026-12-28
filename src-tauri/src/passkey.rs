use std::{
    io::{self, BufRead, BufReader, Read, Write},
    net::{Ipv4Addr, TcpListener, TcpStream},
    time::{Duration, Instant},
};

#[cfg(target_os = "windows")]
fn open_browser(url: &str) -> io::Result<()> {
    use std::ptr::null;
    use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
    let url: Vec<u16> = url.encode_utf16().chain(Some(0)).collect();
    // 交给系统默认浏览器，不经过命令行解释器。
    let result = unsafe {
        ShellExecuteW(std::ptr::null_mut(), null(), url.as_ptr(), null(), null(), SW_SHOWNORMAL)
    };
    if result as isize <= 32 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn open_browser(url: &str) -> io::Result<()> {
    let opener = if cfg!(target_os = "macos") { "/usr/bin/open" } else { "xdg-open" };
    if std::process::Command::new(opener).arg(url).status()?.success() {
        Ok(())
    } else {
        Err(io::Error::other("passkey.unavailable"))
    }
}

// 回调中的签名留在 URL 片段里，随即移除。只有这个一次性的本机页面能回传结果。
const RETURN_PAGE: &str = r#"<!doctype html><meta charset="utf-8">
<meta name="color-scheme" content="light dark"><meta name="referrer" content="no-referrer">
<body><p role="status"></p><script>
const {result, done, retry} = JSON.parse(decodeURIComponent(location.hash.slice(1)));
history.replaceState(null, '', location.pathname);
const statusText = document.querySelector('p');
fetch(location.pathname, {method:'POST', body: JSON.stringify(result)})
  .then(r => { statusText.textContent = r.ok ? done : retry; })
  .catch(() => { statusText.textContent = retry; });
</script></body>"#;

fn receive(mut stream: TcpStream, path: &str, port: u16) -> io::Result<Option<String>> {
    stream.set_nonblocking(false)?;
    stream.set_read_timeout(Some(Duration::from_secs(3)))?;
    let mut input = BufReader::new(&stream);
    let mut request = String::new();
    input.read_line(&mut request)?;
    let mut length = 0;
    let mut same_origin = false;
    let mut local = false;
    let host = format!("127.0.0.1:{port}");
    loop {
        let mut line = String::new();
        if input.read_line(&mut line)? == 0 || line == "\r\n" {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            match name.to_ascii_lowercase().as_str() {
                "content-length" => length = value.trim().parse::<usize>().unwrap_or(0),
                "origin" => same_origin = value.trim() == format!("http://{host}"),
                "host" => local = value.trim() == host,
                _ => {}
            }
        }
    }
    let mut response = None;
    let (status, page) = if local && request.starts_with(&format!("GET {path} HTTP/")) {
        ("200 OK", RETURN_PAGE)
    } else if local && same_origin && request.starts_with(&format!("POST {path} HTTP/"))
        && (1..=65536).contains(&length)
    {
        let mut body = vec![0; length];
        input.read_exact(&mut body)?;
        response = Some(String::from_utf8(body).map_err(io::Error::other)?);
        ("204 No Content", "")
    } else {
        ("404 Not Found", "")
    };
    write!(stream, "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nX-Frame-Options: DENY\r\nConnection: close\r\n\r\n{page}")?;
    Ok(response)
}

fn ceremony(state: &str, payload: &str) -> io::Result<String> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    listener.set_nonblocking(true)?;
    let port = listener.local_addr()?.port();
    let path = format!("/passkey/{state}");
    open_browser(&format!("https://hrt.mtf.quest/mobile-passkey.html#{port}:{payload}"))?;
    let deadline = Instant::now() + Duration::from_secs(180);
    while Instant::now() < deadline {
        match listener.accept() {
            Ok((stream, _)) => {
                if let Ok(Some(result)) = receive(stream, &path, port) {
                    return Ok(result);
                }
            }
            Err(e) if e.kind() == io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(60));
            }
            Err(e) => return Err(e),
        }
    }
    Err(io::ErrorKind::TimedOut.into())
}

#[tauri::command]
pub async fn desktop_passkey(
    window: tauri::WebviewWindow,
    state: String,
    payload: String,
) -> Result<String, String> {
    let result = tauri::async_runtime::spawn_blocking(move || ceremony(&state, &payload))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    let _ = window.set_focus();
    Ok(result)
}
