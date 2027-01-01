//! 在线更新：检查发布页上有没有新版本，下载、校验、安装并重新启动。
//!
//! 有两种方式，自动选择：
//! - 配置了更新签名公钥（`plugins.updater.pubkey`）：用 Tauri 的更新器，下载带签名的更新包，验签后原地替换。
//! - 没有配置：直接从发布页下载这个系统的安装包，核对文件大小和发布页给出的 SHA-256 指纹，
//!   然后运行安装程序（Windows）或替换应用程序（macOS）。安全性依赖 GitHub 的 HTTPS 和发布页本身。
//!
//! 两种方式都要求发布页能被公开访问。
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;

/// 发布页所在的仓库。写死在这里：下载地址只接受这个仓库的发布文件。
const REPO: &str = "Wonvy/ShibaCast";
const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
const READ_TIMEOUT: Duration = Duration::from_secs(30);
const DOWNLOAD_MAX_ATTEMPTS: usize = 4;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo { version: String, current_version: String, notes: Option<String>, date: Option<String> }

/// 下载进度：已下载的字节数，以及总大小（服务器没说时为 None）。
#[derive(Debug, Clone, Serialize)]
pub struct UpdateProgress { downloaded: u64, total: Option<u64> }

/// 同一时间只允许一个下载安装在进行。
static INSTALLING: AtomicBool = AtomicBool::new(false);

/// 配置里的更新签名公钥；没有配置时返回 None。
fn configured_pubkey(app: &AppHandle) -> Option<String> {
    let key = app.config().plugins.0.get("updater")?.get("pubkey")?.as_str()?.trim().to_string();
    (!key.is_empty()).then_some(key)
}

/// 这个系统的安装包在发布页上的文件名结尾；没有对应安装包的系统返回 None。
fn installer_suffix() -> Option<&'static str> {
    if cfg!(all(target_os = "macos", target_arch = "aarch64")) { Some("_aarch64.dmg") }
    else if cfg!(all(target_os = "windows", target_arch = "x86_64")) { Some("-setup.exe") }
    else { None }
}

/// 这个系统能不能在线更新。界面据此决定显示“检查更新”还是只给下载页面的入口。
#[tauri::command]
pub fn update_supported(app: AppHandle) -> bool { configured_pubkey(&app).is_some() || installer_suffix().is_some() }

// ---------- 网络与代理配置 ----------

fn has_proxy_env() -> bool {
    ["HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy", "HTTP_PROXY", "http_proxy"]
        .iter()
        .any(|name| std::env::var(name).ok().is_some_and(|value| !value.trim().is_empty()))
}

/// 解析 `hyper-util` 的 `system-proxy` 尚不支持的 Windows `ProxyServer` 写法：
/// - 分协议格式，如 `http=127.0.0.1:7890;https=127.0.0.1:7890;socks=127.0.0.1:7891`
/// - 非标准 `socks://host:port` 前缀
///
/// 普通的单地址写法（例如 `127.0.0.1:10808`、`http://...`、`socks5://...`）返回 `None`，
/// 直接交给 `reqwest` 内置的 `system-proxy` 处理。
fn parse_windows_fallback_proxy(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() { return None; }
    if trimmed.contains('=') {
        let mut http_entry = None;
        let mut https_entry = None;
        let mut socks_entry = None;
        for part in trimmed.split(';') {
            let Some((scheme, addr)) = part.split_once('=') else { continue };
            let scheme = scheme.trim().to_ascii_lowercase();
            let addr = addr.trim();
            if addr.is_empty() { continue; }
            match scheme.as_str() {
                "https" => https_entry = Some(format_proxy_addr("http", addr)),
                "http" => http_entry = Some(format_proxy_addr("http", addr)),
                "socks" | "socks5h" => socks_entry = Some(format_proxy_addr("socks5h", addr)),
                "socks5" => socks_entry = Some(format_proxy_addr("socks5", addr)),
                "socks4" | "socks4a" => socks_entry = Some(format_proxy_addr(&scheme, addr)),
                _ => {}
            }
        }
        return https_entry.or(http_entry).or(socks_entry);
    }
    if trimmed.len() > "socks://".len() && trimmed[.."socks://".len()].eq_ignore_ascii_case("socks://") {
        return Some(format!("socks5h://{}", &trimmed["socks://".len()..]));
    }
    None
}

fn format_proxy_addr(default_scheme: &str, addr: &str) -> String {
    if let Some(rest) = addr.strip_prefix("socks://").or_else(|| addr.strip_prefix("SOCKS://")) {
        return format!("socks5h://{rest}");
    }
    if addr.contains("://") { addr.to_string() } else { format!("{default_scheme}://{addr}") }
}

fn ipv4_wildcard_to_cidr(value: &str) -> Option<String> {
    let parts: Vec<&str> = value.split('.').collect();
    let wildcard = parts.iter().position(|part| *part == "*")?;
    if wildcard == 0 || wildcard > 3 || parts[wildcard..].iter().any(|part| *part != "*") {
        return None;
    }
    let mut octets = [0u8; 4];
    for (index, part) in parts[..wildcard].iter().enumerate() {
        octets[index] = part.parse().ok()?;
    }
    Some(format!("{}.{}.{}.{}/{}", octets[0], octets[1], octets[2], octets[3], wildcard * 8))
}

fn normalize_windows_proxy_override(raw: &str) -> String {
    raw.split(';')
        .map(str::trim)
        .filter(|entry| !entry.is_empty() && !entry.eq_ignore_ascii_case("<local>"))
        .map(|entry| {
            if let Some(cidr) = ipv4_wildcard_to_cidr(entry) { cidr }
            else if let Some(rest) = entry.strip_prefix("*.") { format!(".{rest}") }
            else { entry.to_string() }
        })
        .collect::<Vec<_>>()
        .join(",")
}

#[cfg(target_os = "windows")]
fn read_windows_fallback_proxy() -> Option<(String, Option<String>)> {
    use windows::{core::{w, PCWSTR}, Win32::System::Registry::*};
    unsafe fn read_reg_string(subkey: PCWSTR, name: PCWSTR) -> Option<String> {
        let mut bytes = 0u32;
        RegGetValueW(HKEY_CURRENT_USER, subkey, name, RRF_RT_REG_SZ, None, None, Some(&mut bytes)).ok()?;
        if bytes < 2 { return None; }
        let mut buf = vec![0u16; (bytes as usize + 1) / 2];
        let mut actual = (buf.len() * 2) as u32;
        RegGetValueW(HKEY_CURRENT_USER, subkey, name, RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr().cast()), Some(&mut actual)).ok()?;
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        let text = String::from_utf16_lossy(&buf[..len]).trim().to_string();
        (!text.is_empty()).then_some(text)
    }

    if has_proxy_env() { return None; }
    let subkey = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings");
    let enabled = unsafe {
        let mut value = 0u32;
        let mut bytes = std::mem::size_of::<u32>() as u32;
        RegGetValueW(HKEY_CURRENT_USER, subkey, w!("ProxyEnable"), RRF_RT_REG_DWORD, None, Some((&mut value as *mut u32).cast()), Some(&mut bytes)).ok()?;
        value
    };
    if enabled == 0 { return None; }
    let server = unsafe { read_reg_string(subkey, w!("ProxyServer")) }?;
    let proxy_url = parse_windows_fallback_proxy(&server)?;
    let override_list = unsafe { read_reg_string(subkey, w!("ProxyOverride")) }
        .map(|raw| normalize_windows_proxy_override(&raw))
        .filter(|value| !value.is_empty());
    Some((proxy_url, override_list))
}

#[cfg(not(target_os = "windows"))]
fn read_windows_fallback_proxy() -> Option<(String, Option<String>)> {
    let _ = has_proxy_env;
    None
}

fn configure_http_client(mut builder: reqwest::ClientBuilder, direct: bool) -> reqwest::ClientBuilder {
    builder = builder.connect_timeout(CONNECT_TIMEOUT).read_timeout(READ_TIMEOUT);
    if direct {
        return builder.no_proxy();
    }
    if let Some((proxy_url, override_list)) = read_windows_fallback_proxy() {
        match reqwest::Proxy::all(&proxy_url) {
            Ok(mut proxy) => {
                if let Some(no_proxy) = override_list.as_deref().and_then(reqwest::NoProxy::from_string) {
                    proxy = proxy.no_proxy(Some(no_proxy));
                }
                log::info!("使用 Windows 分协议系统代理: {proxy_url}");
                builder = builder.proxy(proxy);
            }
            Err(error) => log::warn!("无法应用 Windows 系统代理 {proxy_url}: {error}"),
        }
    }
    builder
}

fn error_source_chain(err: &(dyn std::error::Error + 'static)) -> Vec<String> {
    let mut chain = Vec::new();
    let mut current = err.source();
    while let Some(source) = current {
        let text = source.to_string();
        if !text.is_empty() && chain.last().map(String::as_str) != Some(text.as_str()) {
            chain.push(text);
        }
        current = source.source();
    }
    chain
}

fn describe_reqwest_error(err: &reqwest::Error) -> String {
    let base = err.to_string();
    let causes = error_source_chain(err);
    if causes.is_empty() { base } else { format!("{base} ({})", causes.join(": ")) }
}

fn is_proxy_refused_text(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    lower.contains("connection refused")
        || lower.contains("os error 10061")
        || lower.contains("actively refused")
        || lower.contains("proxy connect")
}

// ---------- 方式一：带签名的更新包 ----------

fn custom_update_endpoint() -> Option<String> {
    std::env::var("SHIBACAST_UPDATE_ENDPOINT")
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

/// 当旧版 GitHub Release 尚未上传 `latest.json`（返回 404 / 缺少清单）时，允许平滑回退到 GitHub Release 安装包校验模式；
/// 但若发现签名或公钥不匹配，绝不回退，必须立即中止并报错。
fn should_fallback_to_release_installer(err_text: &str) -> bool {
    let lower = err_text.to_ascii_lowercase();
    if lower.contains("signature") || lower.contains("minisign") || lower.contains("public key") || lower.contains("pubkey") {
        return false;
    }
    lower.contains("404") || lower.contains("not found") || lower.contains("valid release json") || lower.contains("status code")
}

enum SignedCheckOutcome {
    Checked(Option<tauri_plugin_updater::Update>),
    FallbackToInstaller,
}

fn build_signed_updater(app: &AppHandle, custom: Option<&str>, direct: bool) -> Result<tauri_plugin_updater::Updater, String> {
    let mut builder = app
        .updater_builder()
        .configure_client(move |client| configure_http_client(client, direct));
    if let Some(endpoint) = custom {
        let url: tauri::Url = endpoint
            .parse()
            .map_err(|e| crate::tr!("更新地址格式无效：{}", "Invalid update endpoint URL: {}", e))?;
        builder = builder
            .endpoints(vec![url])
            .map_err(|e| crate::tr!("无法配置更新源：{}", "Could not configure update endpoint: {}", e))?;
    }
    builder
        .build()
        .map_err(|e| crate::tr!("无法启动更新：{}", "Could not start the updater: {}", e))
}

async fn find_signed_update(app: &AppHandle) -> Result<SignedCheckOutcome, String> {
    let custom = custom_update_endpoint();
    let mut last_error = None;
    for direct in [false, true] {
        let updater = build_signed_updater(app, custom.as_deref(), direct)?;
        match updater.check().await {
            Ok(update) => return Ok(SignedCheckOutcome::Checked(update)),
            Err(error) => {
                let text = error.to_string();
                if !direct && is_proxy_refused_text(&text) {
                    log::warn!("签名更新检查通过代理失败（{text}），改用直连重试");
                    last_error = Some(text);
                    continue;
                }
                if custom.is_none() && installer_suffix().is_some() && should_fallback_to_release_installer(&text) {
                    log::info!("签名清单暂不可用（{text}），回退到发布页安装包检查");
                    return Ok(SignedCheckOutcome::FallbackToInstaller);
                }
                last_error = Some(text);
                break;
            }
        }
    }
    let error = last_error.unwrap_or_default();
    Err(crate::tr!(
        "无法获取更新信息：{}。请检查网络，或打开下载页面手动更新",
        "Could not get update information: {}. Check your network, or open the download page to update manually",
        error
    ))
}

// ---------- 方式二：直接下载安装包 ----------

#[derive(Debug, Deserialize)]
struct ReleaseAsset { name: String, browser_download_url: String, size: u64, #[serde(default)] digest: Option<String> }
#[derive(Debug, Deserialize)]
struct Release { tag_name: String, #[serde(default)] body: Option<String>, #[serde(default)] published_at: Option<String>, #[serde(default)] assets: Vec<ReleaseAsset> }

/// 发布页上比当前版本新、并且有这个系统安装包的版本。
struct InstallerUpdate { version: String, notes: Option<String>, date: Option<String>, asset: ReleaseAsset }

fn http_client(direct: bool) -> Result<reqwest::Client, String> {
    // 请求里只带一个固定的客户端名称，不包含任何用户信息
    configure_http_client(reqwest::Client::builder().user_agent("ShibaCast-Updater"), direct)
        .build()
        .map_err(|e| e.to_string())
}

/// 从发布信息里挑出可以安装的更新。纯逻辑，方便测试。
fn pick_installer_update(release: Release, current: &semver::Version, suffix: &str) -> Result<Option<InstallerUpdate>, String> {
    let version = release.tag_name.trim_start_matches('v').to_string();
    let latest = semver::Version::parse(&version).map_err(|_| crate::tr!("发布页上的版本号无法识别：{}", "The version on the releases page is not recognised: {}", release.tag_name))?;
    if latest <= *current { return Ok(None); }
    let prefix = format!("https://github.com/{REPO}/releases/download/");
    let asset = release.assets.into_iter().find(|asset| asset.name.ends_with(suffix) && asset.browser_download_url.starts_with(&prefix))
        .ok_or_else(|| crate::tr!("新版本 {} 还没有适合这个系统的安装包，请稍后再试", "Version {} has no installer for this system yet. Try again later", version))?;
    Ok(Some(InstallerUpdate { version, notes: release.body.filter(|notes| !notes.trim().is_empty()), date: release.published_at.map(|date| date.chars().take(10).collect()), asset }))
}

async fn find_installer_update(app: &AppHandle) -> Result<Option<InstallerUpdate>, String> {
    let suffix = installer_suffix().ok_or_else(|| crate::tr!("这个系统没有可以在线更新的安装包，请打开下载页面手动更新", "There is no installer for online updates on this system. Open the download page to update manually"))?;
    let url = format!("https://api.github.com/repos/{REPO}/releases/latest");
    let mut response = None;
    let mut last_error = String::new();
    for direct in [false, true] {
        match http_client(direct)?.get(&url).header("Accept", "application/vnd.github+json").send().await {
            Ok(resp) => { response = Some(resp); break; }
            Err(error) => {
                let detail = describe_reqwest_error(&error);
                log::warn!("获取发布页信息失败（direct={direct}）: {detail}");
                last_error = detail;
                if !direct && is_proxy_refused_text(&last_error) {
                    log::info!("系统代理拒绝连接，改用直连重试获取发布页");
                    continue;
                }
                break;
            }
        }
    }
    let response = response.ok_or_else(|| crate::tr!("无法连接发布页：{}。请检查网络", "Could not reach the releases page: {}. Check your network", last_error))?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(crate::tr!("读不到发布页：它目前不是公开的，或者还没有发布过版本", "The releases page cannot be read: it is not public, or nothing has been released yet"));
    }
    if !response.status().is_success() {
        return Err(crate::tr!("发布页返回了错误（{}），请稍后再试", "The releases page returned an error ({}). Try again later", response.status()));
    }
    let release: Release = response.json().await.map_err(|e| crate::tr!("发布页的信息无法识别：{}", "The release information could not be read: {}", e))?;
    pick_installer_update(release, &app.package_info().version, suffix)
}

/// 解析 `Content-Range: bytes <start>-<end>/<total>`，返回 `(start, total)`。
fn parse_content_range(header: &str) -> Option<(u64, Option<u64>)> {
    let range = header.trim().strip_prefix("bytes ")?;
    let (span, total_str) = range.split_once('/')?;
    let (start_str, _end_str) = span.split_once('-')?;
    let start = start_str.trim().parse::<u64>().ok()?;
    let total = if total_str.trim() == "*" { None } else { total_str.trim().parse::<u64>().ok() };
    Some((start, total))
}

fn is_retryable_status(status: reqwest::StatusCode) -> bool {
    status.is_server_error()
        || status == reqwest::StatusCode::REQUEST_TIMEOUT
        || status == reqwest::StatusCode::TOO_MANY_REQUESTS
}

async fn hash_file_sha256(path: &Path) -> Result<(u64, String), String> {
    use tokio::io::AsyncReadExt;
    let mut file = tokio::fs::File::open(path).await
        .map_err(|e| crate::tr!("无法读取已下载的更新文件：{}", "Could not read the downloaded update file: {}", e))?;
    let mut hasher = Sha256::new();
    let mut total = 0u64;
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        let read = file.read(&mut buf).await
            .map_err(|e| crate::tr!("无法读取已下载的更新文件：{}", "Could not read the downloaded update file: {}", e))?;
        if read == 0 { break; }
        hasher.update(&buf[..read]);
        total += read as u64;
    }
    let digest = hasher.finalize().iter().map(|byte| format!("{byte:02x}")).collect::<String>();
    Ok((total, digest))
}

/// 下载安装包到指定目录，支持断点续传、失败重试、系统代理异常时自动回退直连，并核对大小和指纹。
async fn download_installer_to_dir<F>(dir: &Path, asset: &ReleaseAsset, mut on_progress: F) -> Result<PathBuf, String>
where
    F: FnMut(UpdateProgress),
{
    use std::io::SeekFrom;
    use tokio::io::{AsyncSeekExt, AsyncWriteExt};

    tokio::fs::create_dir_all(dir).await.map_err(|e| e.to_string())?;
    // 文件名来自网络：只取最后一段，防止写到别的目录
    let name = Path::new(&asset.name).file_name().ok_or_else(|| "invalid asset name".to_string())?;
    let final_path = dir.join(name);
    let part_path = dir.join(format!("{}.part", name.to_string_lossy()));
    let _ = tokio::fs::remove_file(&part_path).await;

    let mut downloaded = 0u64;
    let mut total = (asset.size > 0).then_some(asset.size);
    let mut use_direct = false;
    let mut last_error = String::new();
    let mut reported = std::time::Instant::now();

    for attempt in 1..=DOWNLOAD_MAX_ATTEMPTS {
        let client = http_client(use_direct)?;
        let mut request = client.get(&asset.browser_download_url);
        if downloaded > 0 {
            request = request.header(reqwest::header::RANGE, format!("bytes={downloaded}-"));
        }

        let response = match request.send().await {
            Ok(response) => response,
            Err(error) => {
                let detail = describe_reqwest_error(&error);
                log::warn!("更新下载请求失败（第 {attempt}/{DOWNLOAD_MAX_ATTEMPTS} 次，direct={use_direct}）: {detail}");
                last_error = crate::tr!("下载失败：{}", "The download failed: {}", detail);
                if !use_direct && (is_proxy_refused_text(&detail) || (attempt + 1 == DOWNLOAD_MAX_ATTEMPTS && downloaded == 0)) {
                    log::info!("代理连接失败，下次重试切换为直连");
                    use_direct = true;
                }
                if attempt < DOWNLOAD_MAX_ATTEMPTS {
                    tokio::time::sleep(Duration::from_secs(attempt as u64)).await;
                    continue;
                }
                break;
            }
        };

        let status = response.status();
        if downloaded > 0 && status == reqwest::StatusCode::RANGE_NOT_SATISFIABLE {
            if asset.size > 0 && downloaded == asset.size {
                last_error.clear();
                break;
            }
            downloaded = 0;
            let _ = tokio::fs::remove_file(&part_path).await;
            if attempt < DOWNLOAD_MAX_ATTEMPTS { continue; }
        }

        if !status.is_success() {
            let detail = format!("HTTP {status} ({})", response.url());
            log::warn!("更新下载返回异常状态（第 {attempt}/{DOWNLOAD_MAX_ATTEMPTS} 次）: {detail}");
            last_error = crate::tr!("下载失败：{}", "The download failed: {}", detail);
            if is_retryable_status(status) && attempt < DOWNLOAD_MAX_ATTEMPTS {
                tokio::time::sleep(Duration::from_secs(attempt as u64)).await;
                continue;
            }
            let _ = tokio::fs::remove_file(&part_path).await;
            return Err(last_error);
        }

        let parsed_range = response.headers()
            .get(reqwest::header::CONTENT_RANGE)
            .and_then(|value| value.to_str().ok())
            .and_then(parse_content_range);
        let resuming = downloaded > 0
            && status == reqwest::StatusCode::PARTIAL_CONTENT
            && parsed_range.is_some_and(|(start, _)| start == downloaded);

        let mut file = if resuming {
            total = parsed_range.and_then(|(_, total)| total)
                .or_else(|| response.content_length().map(|len| downloaded + len))
                .or(total);
            let mut file = tokio::fs::OpenOptions::new().create(true).write(true).open(&part_path).await
                .map_err(|e| crate::tr!("无法保存更新文件：{}", "Could not save the update file: {}", e))?;
            file.set_len(downloaded).await
                .map_err(|e| crate::tr!("无法保存更新文件：{}", "Could not save the update file: {}", e))?;
            file.seek(SeekFrom::Start(downloaded)).await
                .map_err(|e| crate::tr!("无法保存更新文件：{}", "Could not save the update file: {}", e))?;
            log::info!("更新断点续传：从 {downloaded} 字节继续下载");
            file
        } else {
            downloaded = 0;
            total = response.content_length().or_else(|| (asset.size > 0).then_some(asset.size));
            tokio::fs::File::create(&part_path).await
                .map_err(|e| crate::tr!("无法保存更新文件：{}", "Could not save the update file: {}", e))?
        };

        let mut stream = response.bytes_stream();
        let mut stream_err = None;
        while let Some(chunk) = stream.next().await {
            match chunk {
                Ok(chunk) => {
                    file.write_all(&chunk).await
                        .map_err(|e| crate::tr!("无法保存更新文件：{}", "Could not save the update file: {}", e))?;
                    downloaded += chunk.len() as u64;
                    // 进度每 80 毫秒报一次，避免界面被事件淹没
                    if reported.elapsed().as_millis() >= 80 {
                        on_progress(UpdateProgress { downloaded, total });
                        reported = std::time::Instant::now();
                    }
                }
                Err(error) => {
                    let detail = describe_reqwest_error(&error);
                    log::warn!("更新下载中断（第 {attempt}/{DOWNLOAD_MAX_ATTEMPTS} 次，已下载 {downloaded} 字节）: {detail}");
                    stream_err = Some(crate::tr!("下载中断：{}", "The download was interrupted: {}", detail));
                    break;
                }
            }
        }
        file.flush().await.map_err(|e| crate::tr!("无法保存更新文件：{}", "Could not save the update file: {}", e))?;
        drop(file);
        on_progress(UpdateProgress { downloaded, total });

        if let Some(error) = stream_err {
            last_error = error;
            if attempt < DOWNLOAD_MAX_ATTEMPTS {
                tokio::time::sleep(Duration::from_secs(attempt as u64)).await;
                continue;
            }
            break;
        }
        if asset.size > 0 && downloaded < asset.size && attempt < DOWNLOAD_MAX_ATTEMPTS {
            log::warn!("更新下载提前结束（第 {attempt}/{DOWNLOAD_MAX_ATTEMPTS} 次，{downloaded}/{} 字节），尝试续传", asset.size);
            last_error = crate::tr!("下载的文件不完整（{} / {} 字节），请重试", "The downloaded file is incomplete ({} / {} bytes). Try again", downloaded, asset.size);
            tokio::time::sleep(Duration::from_secs(attempt as u64)).await;
            continue;
        }
        last_error.clear();
        break;
    }

    if !last_error.is_empty() && (asset.size == 0 || downloaded != asset.size) {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err(last_error);
    }

    let (actual_size, digest) = hash_file_sha256(&part_path).await?;
    if let Err(error) = verify_download(actual_size, &digest, asset) {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err(error);
    }
    let _ = tokio::fs::remove_file(&final_path).await;
    tokio::fs::rename(&part_path, &final_path).await
        .map_err(|e| crate::tr!("无法保存更新文件：{}", "Could not save the update file: {}", e))?;
    Ok(final_path)
}

/// 下载安装包并核对大小和指纹，返回保存的位置。
async fn download_installer(app: &AppHandle, asset: &ReleaseAsset) -> Result<PathBuf, String> {
    let dir = std::env::temp_dir().join("ShibaCast-update");
    download_installer_to_dir(&dir, asset, |progress| {
        let _ = app.emit("update-progress", progress);
    }).await
}

/// 下载下来的文件和发布页上登记的是否一致。
fn verify_download(downloaded: u64, sha256: &str, asset: &ReleaseAsset) -> Result<(), String> {
    if downloaded != asset.size {
        return Err(crate::tr!("下载的文件不完整（{} / {} 字节），请重试", "The downloaded file is incomplete ({} / {} bytes). Try again", downloaded, asset.size));
    }
    if let Some(expected) = asset.digest.as_deref().and_then(|digest| digest.strip_prefix("sha256:")) {
        if !expected.eq_ignore_ascii_case(sha256) {
            return Err(crate::tr!("下载的文件和发布页上的指纹不一致，已放弃安装", "The downloaded file does not match the fingerprint on the releases page. Installation was abandoned"));
        }
    }
    Ok(())
}

/// Windows：运行安装程序（只显示进度，装完自动重新打开软件），然后退出当前的软件让它替换文件。
#[cfg(target_os = "windows")]
fn run_installer(app: &AppHandle, installer: &Path) -> Result<(), String> {
    std::process::Command::new(installer).args(["/P", "/R", "/UPDATE"]).spawn()
        .map_err(|e| crate::tr!("无法启动安装程序：{}", "Could not start the installer: {}", e))?;
    app.exit(0);
    Ok(())
}

/// macOS：把磁盘映像里的新版本换到当前应用程序所在的位置，然后重新启动。
#[cfg(target_os = "macos")]
fn run_installer(app: &AppHandle, installer: &Path) -> Result<(), String> {
    use std::process::Command;
    let run = |command: &mut Command| -> Result<(), String> {
        let output = command.output().map_err(|e| e.to_string())?;
        if output.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&output.stderr).trim().to_string()) }
    };
    // 当前的应用程序包：…/ShibaCast.app/Contents/MacOS/shibacast 往上三层
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let bundle = exe.ancestors().nth(3).filter(|path| path.extension().is_some_and(|ext| ext == "app"))
        .ok_or_else(|| crate::tr!("当前不是从应用程序包里运行的，无法自动替换，请打开下载页面手动更新", "The app is not running from an application bundle, so it cannot replace itself. Open the download page to update manually"))?.to_path_buf();
    let work = installer.parent().unwrap_or(Path::new("/tmp")).to_path_buf();
    let mount = work.join("mount");
    let _ = Command::new("hdiutil").args(["detach", "-quiet", "-force"]).arg(&mount).output();
    let _ = std::fs::remove_dir_all(&mount);
    std::fs::create_dir_all(&mount).map_err(|e| e.to_string())?;
    run(Command::new("hdiutil").args(["attach", "-nobrowse", "-readonly", "-noautoopen", "-mountpoint"]).arg(&mount).arg(installer))
        .map_err(|e| crate::tr!("无法打开更新文件：{}", "Could not open the update file: {}", e))?;
    let result = (|| -> Result<(), String> {
        let source = std::fs::read_dir(&mount).map_err(|e| e.to_string())?.filter_map(Result::ok).map(|entry| entry.path())
            .find(|path| path.extension().is_some_and(|ext| ext == "app"))
            .ok_or_else(|| crate::tr!("更新文件里没有找到应用程序", "No application was found in the update file"))?;
        // 先完整复制到旁边，再和旧版本对调：中途失败时旧版本还在
        let staged = bundle.with_extension("app.update");
        let previous = bundle.with_extension("app.previous");
        let _ = std::fs::remove_dir_all(&staged);
        let _ = std::fs::remove_dir_all(&previous);
        run(Command::new("ditto").arg(&source).arg(&staged)).map_err(|e| crate::tr!("无法写入应用程序所在的文件夹：{}。请打开下载页面手动更新", "Could not write to the folder that holds the app: {}. Open the download page to update manually", e))?;
        std::fs::rename(&bundle, &previous).map_err(|e| crate::tr!("无法替换旧版本：{}", "Could not replace the old version: {}", e))?;
        if let Err(error) = std::fs::rename(&staged, &bundle) {
            let _ = std::fs::rename(&previous, &bundle);
            return Err(crate::tr!("无法替换旧版本：{}", "Could not replace the old version: {}", error));
        }
        let _ = std::fs::remove_dir_all(&previous);
        Ok(())
    })();
    let _ = Command::new("hdiutil").args(["detach", "-quiet", "-force"]).arg(&mount).output();
    result?;
    log::info!("新版本已替换到 {}，重新启动", bundle.display());
    app.restart()
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn run_installer(_app: &AppHandle, _installer: &Path) -> Result<(), String> {
    Err(crate::tr!("这个系统不支持自动安装，请打开下载页面手动更新", "Automatic installation is not supported on this system. Open the download page to update manually"))
}

// ---------- 界面调用的命令 ----------

/// 检查有没有新版本。有的话返回版本号和更新说明，已经是最新时返回 None。
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    let current_version = app.package_info().version.to_string();
    if configured_pubkey(&app).is_some() {
        match find_signed_update(&app).await? {
            SignedCheckOutcome::Checked(found) => {
                return Ok(found.map(|update| UpdateInfo {
                    version: update.version.clone(),
                    current_version: update.current_version.clone(),
                    notes: update.body.clone().filter(|notes| !notes.trim().is_empty()),
                    date: update.date.map(|date| date.date().to_string()),
                }));
            }
            SignedCheckOutcome::FallbackToInstaller => {}
        }
    }
    Ok(find_installer_update(&app).await?.map(|update| UpdateInfo { version: update.version, current_version, notes: update.notes, date: update.date }))
}

/// 下载并安装新版本，然后重新启动。下载进度通过 `update-progress` 事件发给界面。
/// 正在录制时不允许更新：安装会关掉软件，录制中的内容会中断。
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    let recording = {
        let state = app.state::<crate::core::state::RecordingState>();
        let service = state.service.lock().map_err(|e| e.to_string())?;
        service.get_recording_status().map(|status| status.recording).unwrap_or(false)
    };
    if recording { return Err(crate::tr!("正在录制，请先停止录制再更新", "A recording is in progress. Stop it before updating")); }
    if INSTALLING.swap(true, Ordering::SeqCst) { return Err(crate::tr!("更新已经在进行中", "An update is already in progress")); }
    let result = install(&app).await;
    INSTALLING.store(false, Ordering::SeqCst);
    result
}

async fn install(app: &AppHandle) -> Result<(), String> {
    let up_to_date = || crate::tr!("已经是最新版本", "You already have the latest version");
    if configured_pubkey(app).is_some() {
        match find_signed_update(app).await? {
            SignedCheckOutcome::Checked(found) => {
                let update = found.ok_or_else(up_to_date)?;
                log::info!("开始下载签名更新 {} -> {}", update.current_version, update.version);
                let mut downloaded = 0u64;
                let progress_app = app.clone();
                update.download_and_install(
                    move |chunk, total| { downloaded += chunk as u64; let _ = progress_app.emit("update-progress", UpdateProgress { downloaded, total }); },
                    || log::info!("更新下载完成，开始安装"),
                ).await.map_err(|e| crate::tr!("更新失败：{}。可以打开下载页面手动更新", "The update failed: {}. You can open the download page to update manually", e))?;
                log::info!("更新已安装，重新启动");
                app.restart()
            }
            SignedCheckOutcome::FallbackToInstaller => {}
        }
    }
    let update = find_installer_update(app).await?.ok_or_else(up_to_date)?;
    log::info!("开始下载安装包 {}（{} 字节）", update.asset.name, update.asset.size);
    let installer = download_installer(app, &update.asset).await?;
    log::info!("安装包已下载并核对通过: {}", installer.display());
    run_installer(app, &installer)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(tag: &str, assets: &[(&str, &str)]) -> Release {
        Release { tag_name: tag.into(), body: Some("修复".into()), published_at: Some("2026-01-02T03:04:05Z".into()),
            assets: assets.iter().map(|(name, url)| ReleaseAsset { name: name.to_string(), browser_download_url: url.to_string(), size: 10, digest: None }).collect() }
    }

    #[test]
    fn newer_releases_with_a_matching_installer_are_offered() {
        let current = semver::Version::parse("0.3.5").unwrap();
        let good = "https://github.com/Wonvy/ShibaCast/releases/download/v0.4.0/ShibaCast_0.4.0_x64-setup.exe";
        let update = pick_installer_update(release("v0.4.0", &[("ShibaCast_0.4.0_aarch64.dmg", "https://github.com/Wonvy/ShibaCast/releases/download/v0.4.0/a.dmg"), ("ShibaCast_0.4.0_x64-setup.exe", good)]), &current, "-setup.exe").unwrap().unwrap();
        assert_eq!(update.version, "0.4.0");
        assert_eq!(update.asset.browser_download_url, good);
        assert_eq!(update.date.as_deref(), Some("2026-01-02"));
        // 同版本或更旧：没有更新
        assert!(pick_installer_update(release("v0.3.5", &[("x-setup.exe", good)]), &current, "-setup.exe").unwrap().is_none());
        assert!(pick_installer_update(release("v0.3.4", &[("x-setup.exe", good)]), &current, "-setup.exe").unwrap().is_none());
        // 版本是新的，但还没有这个系统的安装包
        assert!(pick_installer_update(release("v0.4.0", &[("ShibaCast_0.4.0_aarch64.dmg", good)]), &current, "-setup.exe").is_err());
        // 下载地址不在这个仓库的发布页下面：不接受
        assert!(pick_installer_update(release("v0.4.0", &[("x-setup.exe", "https://example.com/x-setup.exe")]), &current, "-setup.exe").is_err());
        assert!(pick_installer_update(release("nightly", &[]), &current, "-setup.exe").is_err());
    }

    #[test]
    fn downloads_must_match_the_published_size_and_fingerprint() {
        let asset = |digest: Option<&str>| ReleaseAsset { name: "a".into(), browser_download_url: String::new(), size: 3, digest: digest.map(str::to_string) };
        let sha = format!("{:x}", Sha256::digest(b"abc"));
        assert!(verify_download(3, &sha, &asset(Some(&format!("sha256:{}", sha.to_uppercase())))).is_ok());
        assert!(verify_download(3, &sha, &asset(None)).is_ok());
        assert!(verify_download(2, &sha, &asset(None)).is_err());
        assert!(verify_download(3, &sha, &asset(Some("sha256:0000"))).is_err());
    }

    #[test]
    fn missing_manifest_falls_back_to_installer_but_signature_errors_never_fallback() {
        assert!(should_fallback_to_release_installer("network error: status code 404 Not Found"));
        assert!(should_fallback_to_release_installer("did not receive a valid release JSON"));
        assert!(!should_fallback_to_release_installer("signature verification failed"));
        assert!(!should_fallback_to_release_installer("minisign public key mismatch"));
        assert!(!should_fallback_to_release_installer("connection timed out"));
    }

    #[test]
    fn windows_per_protocol_proxy_strings_and_overrides_are_parsed() {
        // 单地址由 reqwest 内置 system-proxy 原生处理
        assert_eq!(parse_windows_fallback_proxy("127.0.0.1:10808"), None);
        assert_eq!(parse_windows_fallback_proxy("http://127.0.0.1:7890"), None);
        // 分协议写法：优先 https，其次 http，再次 socks
        assert_eq!(
            parse_windows_fallback_proxy("http=127.0.0.1:7890;https=127.0.0.1:7891;socks=127.0.0.1:7892").as_deref(),
            Some("http://127.0.0.1:7891")
        );
        assert_eq!(
            parse_windows_fallback_proxy("http=127.0.0.1:7890").as_deref(),
            Some("http://127.0.0.1:7890")
        );
        assert_eq!(
            parse_windows_fallback_proxy("socks=127.0.0.1:10808").as_deref(),
            Some("socks5h://127.0.0.1:10808")
        );
        assert_eq!(
            parse_windows_fallback_proxy("socks://127.0.0.1:10808").as_deref(),
            Some("socks5h://127.0.0.1:10808")
        );
        assert_eq!(
            normalize_windows_proxy_override("<local>;localhost;127.*;10.*;192.168.*;*.example.com"),
            "localhost,127.0.0.0/8,10.0.0.0/8,192.168.0.0/16,.example.com"
        );
        assert_eq!(parse_content_range("bytes 1024-2047/4096"), Some((1024, Some(4096))));
        assert_eq!(parse_content_range("bytes 0-9/*"), Some((0, None)));
        assert_eq!(parse_content_range("invalid"), None);
        assert!(is_proxy_refused_text("tcp connect error: 由于目标计算机积极拒绝，无法连接。 (os error 10061)"));
        assert!(!is_proxy_refused_text("operation timed out"));
    }

    #[tokio::test]
    async fn download_resumes_after_mid_stream_cut_and_verifies_sha256() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        let payload: Vec<u8> = (0..12000u32).map(|i| (i % 251) as u8).collect();
        let sha = format!("{:x}", Sha256::digest(&payload));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server_payload = payload.clone();

        let server = tokio::spawn(async move {
            for hit in 0..2 {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut req_buf = [0u8; 2048];
                let n = socket.read(&mut req_buf).await.unwrap();
                let req = String::from_utf8_lossy(&req_buf[..n]);
                if hit == 0 {
                    // 第一次故意只发前 4000 字节然后断开，模拟下载中断
                    let header = format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        server_payload.len()
                    );
                    socket.write_all(header.as_bytes()).await.unwrap();
                    socket.write_all(&server_payload[..4000]).await.unwrap();
                    let _ = socket.shutdown().await;
                } else {
                    assert!(req.contains("range: bytes=4000-") || req.contains("Range: bytes=4000-"), "missing Range header: {req}");
                    let rest = &server_payload[4000..];
                    let header = format!(
                        "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes 4000-{}/{}\r\nConnection: close\r\n\r\n",
                        rest.len(),
                        server_payload.len() - 1,
                        server_payload.len()
                    );
                    socket.write_all(header.as_bytes()).await.unwrap();
                    socket.write_all(rest).await.unwrap();
                    let _ = socket.shutdown().await;
                }
            }
        });

        let dir = std::env::temp_dir().join(format!("shibacast-update-resume-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let asset = ReleaseAsset {
            name: "ShibaCast_test-setup.exe".into(),
            browser_download_url: format!("http://{addr}/ShibaCast_test-setup.exe"),
            size: payload.len() as u64,
            digest: Some(format!("sha256:{sha}")),
        };
        let mut last_downloaded = 0u64;
        let saved = download_installer_to_dir(&dir, &asset, |progress| {
            last_downloaded = progress.downloaded;
        }).await.unwrap();
        server.await.unwrap();

        assert_eq!(last_downloaded, payload.len() as u64);
        assert_eq!(std::fs::read(&saved).unwrap(), payload);
        assert!(!dir.join("ShibaCast_test-setup.exe.part").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    #[ignore = "requires network access to GitHub Releases"]
    async fn live_github_release_download_uses_system_proxy() {
        let client = http_client(false).unwrap();
        let response = client
            .get("https://github.com/Wonvy/ShibaCast/releases/download/v0.4.11/ShibaCast_0.4.11_x64-setup.exe")
            .header(reqwest::header::RANGE, "bytes=0-1023")
            .send()
            .await
            .expect("GitHub release download request should succeed via system proxy");
        assert!(response.status().is_success(), "unexpected status: {}", response.status());
        let bytes = response.bytes().await.unwrap();
        assert_eq!(bytes.len(), 1024);
    }
}
