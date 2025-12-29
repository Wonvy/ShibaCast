use std::sync::Mutex;

use base64::{engine::general_purpose, Engine as _};
use windows::core::Result as WinResult;
use windows::Win32::Foundation::RECT;
use windows::Win32::Graphics::Direct3D::{D3D_DRIVER_TYPE_HARDWARE, D3D_FEATURE_LEVEL};
use windows::Win32::Graphics::Direct3D11::{
    D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D, D3D11_BOX,
    D3D11_CPU_ACCESS_READ, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_MAP_READ,
    D3D11_TEXTURE2D_DESC, D3D11_USAGE_STAGING,
};
use windows::Win32::Graphics::Dxgi::{
    IDXGIAdapter1, IDXGIDevice, IDXGIOutput1, IDXGIOutputDuplication, IDXGIResource,
    DXGI_ERROR_ACCESS_LOST, DXGI_ERROR_WAIT_TIMEOUT, DXGI_OUTDUPL_FRAME_INFO, DXGI_OUTPUT_DESC,
};
use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
use windows_core::ComInterface;

use crate::platform::screen_capture::RawRgbaFrame;

#[derive(Clone, Copy, Debug)]
struct OutputRect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

impl OutputRect {
    fn from_rect(r: RECT) -> Self {
        Self {
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
        }
    }

    fn intersect(&self, x: i32, y: i32, w: u32, h: u32) -> Option<(i32, i32, u32, u32)> {
        if w == 0 || h == 0 {
            return None;
        }
        let x1 = x.saturating_add(w as i32);
        let y1 = y.saturating_add(h as i32);
        let ix0 = x.max(self.left);
        let iy0 = y.max(self.top);
        let ix1 = x1.min(self.right);
        let iy1 = y1.min(self.bottom);
        if ix1 <= ix0 || iy1 <= iy0 {
            None
        } else {
            Some((ix0, iy0, (ix1 - ix0) as u32, (iy1 - iy0) as u32))
        }
    }
}

struct DxgiOutputDuplicator {
    rect: OutputRect,
    duplication: IDXGIOutputDuplication,
}

struct DxgiDuplicator {
    device: ID3D11Device,
    context: ID3D11DeviceContext,
    outputs: Vec<DxgiOutputDuplicator>,
}

impl DxgiDuplicator {
    pub fn new() -> WinResult<Self> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }

        let mut device: Option<ID3D11Device> = None;
        let mut context: Option<ID3D11DeviceContext> = None;
        let mut feature_level = D3D_FEATURE_LEVEL(0);

        unsafe {
            // windows-rs 0.52 的绑定没有 SDKVersion 参数（共 9 个参数）
            D3D11CreateDevice(
                None,
                D3D_DRIVER_TYPE_HARDWARE,
                None,
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                None,
                0,
                Some(&mut device),
                Some(&mut feature_level),
                Some(&mut context),
            )?;
        }

        let device = device.ok_or_else(windows::core::Error::from_win32)?;
        let context = context.ok_or_else(windows::core::Error::from_win32)?;

        let dxgi_device: IDXGIDevice = device.cast()?;
        let adapter: IDXGIAdapter1 = unsafe { dxgi_device.GetAdapter()?.cast()? };

        let mut outputs = Vec::new();
        let mut i = 0;
        loop {
            let output = unsafe { adapter.EnumOutputs(i) };
            let output = match output {
                Ok(o) => o,
                Err(_) => break,
            };
            i += 1;

            let output1: IDXGIOutput1 = output.cast()?;
            let mut desc = DXGI_OUTPUT_DESC::default();
            unsafe { output.GetDesc(&mut desc)?; }
            let rect = OutputRect::from_rect(desc.DesktopCoordinates);

            let duplication = unsafe { output1.DuplicateOutput(&device)? };
            outputs.push(DxgiOutputDuplicator { rect, duplication });
        }

        if outputs.is_empty() {
            return Err(windows::core::Error::new(
                windows::core::HRESULT::from_win32(0x80004005),
                "No DXGI outputs found".into(),
            ));
        }

        Ok(Self {
            device,
            context,
            outputs,
        })
    }

    fn capture_output_region_rgba(
        device: &ID3D11Device,
        context: &ID3D11DeviceContext,
        out: &mut DxgiOutputDuplicator,
        x: i32,
        y: i32,
        width: u32,
        height: u32,
    ) -> Result<Option<Vec<u8>>, String> {
        if width == 0 || height == 0 {
            return Ok(Some(Vec::new()));
        }

        // Convert global desktop coords to output-local coords
        let rel_x = (x - out.rect.left).max(0) as u32;
        let rel_y = (y - out.rect.top).max(0) as u32;

        let mut frame_info = DXGI_OUTDUPL_FRAME_INFO::default();
        let mut resource: Option<IDXGIResource> = None;

        let acquire = unsafe { out.duplication.AcquireNextFrame(16, &mut frame_info, &mut resource) };
        if let Err(e) = acquire {
            let code = e.code();
            if code == DXGI_ERROR_WAIT_TIMEOUT {
                // 没有新帧：不算错误，前端应保持上一帧避免频闪
                return Ok(None);
            }
            if code == DXGI_ERROR_ACCESS_LOST {
                return Err("DXGI access lost".to_string());
            }
            return Err(format!("AcquireNextFrame failed: {}", e));
        }

        struct ReleaseGuard<'a>(&'a IDXGIOutputDuplication);
        impl<'a> Drop for ReleaseGuard<'a> {
            fn drop(&mut self) {
                unsafe {
                    let _ = self.0.ReleaseFrame();
                }
            }
        }
        let _guard = ReleaseGuard(&out.duplication);

        let resource = resource.ok_or("DXGI resource missing".to_string())?;
        let frame_tex: ID3D11Texture2D = resource
            .cast::<ID3D11Texture2D>()
            .map_err(|e| format!("Cast frame texture failed: {}", e))?;

        // Create staging texture for CPU read
        let desc = D3D11_TEXTURE2D_DESC {
            Width: width,
            Height: height,
            MipLevels: 1,
            ArraySize: 1,
            Format: DXGI_FORMAT_B8G8R8A8_UNORM,
            SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
            Usage: D3D11_USAGE_STAGING,
            BindFlags: 0,
            CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
            MiscFlags: 0,
        };

        let mut staging: Option<ID3D11Texture2D> = None;
        unsafe {
            device
                .CreateTexture2D(&desc, None, Some(&mut staging))
                .map_err(|e| format!("CreateTexture2D failed: {}", e))?;
        }
        let staging = staging.ok_or("Failed to create staging texture".to_string())?;

        let src_box = D3D11_BOX {
            left: rel_x,
            top: rel_y,
            front: 0,
            right: rel_x + width,
            bottom: rel_y + height,
            back: 1,
        };

        unsafe {
            context.CopySubresourceRegion(
                &staging,
                0,
                0,
                0,
                0,
                &frame_tex,
                0,
                Some(&src_box),
            );
        }

        let mut mapped = windows::Win32::Graphics::Direct3D11::D3D11_MAPPED_SUBRESOURCE::default();
        unsafe {
            context
                .Map(&staging, 0, D3D11_MAP_READ, 0, Some(&mut mapped))
                .map_err(|e| format!("Map failed: {}", e))?;
        }

        let row_pitch = mapped.RowPitch as usize;
        let src_ptr = mapped.pData as *const u8;
        let dst_row_bytes = (width * 4) as usize;

        let mut rgba = vec![0u8; (width * height * 4) as usize];
        for row in 0..height as usize {
            unsafe {
                let src = std::slice::from_raw_parts(src_ptr.add(row * row_pitch), dst_row_bytes);
                let dst = &mut rgba[row * dst_row_bytes..(row + 1) * dst_row_bytes];
                // BGRA -> RGBA
                for px in 0..(width as usize) {
                    let si = px * 4;
                    let di = px * 4;
                    dst[di] = src[si + 2];
                    dst[di + 1] = src[si + 1];
                    dst[di + 2] = src[si];
                    dst[di + 3] = src[si + 3];
                }
            }
        }

        unsafe {
            context.Unmap(&staging, 0);
        }

        Ok(Some(rgba))
    }

    pub fn capture_rgba_base64(
        &mut self,
        x: i32,
        y: i32,
        width: u32,
        height: u32,
    ) -> Result<Option<RawRgbaFrame>, String> {
        if width == 0 || height == 0 {
            return Err("Invalid capture size".to_string());
        }

        // 输出固定为“请求尺寸”，越界/跨显示器的部分用黑色填充（避免前端缩放推导导致右侧缺失/闪动）
        let req_x = x;
        let req_y = y;
        let req_w = width;
        let req_h = height;

        // 初始化为黑底（alpha=255），保证即使某些像素 alpha=0 也不会“透明漏底”
        let mut out_rgba = vec![0u8; (req_w * req_h * 4) as usize];
        for i in (0..out_rgba.len()).step_by(4) {
            out_rgba[i + 3] = 255;
        }

        let mut any_intersection = false;
        let mut any_captured = false;
        let mut had_timeout = false;

        for out in &mut self.outputs {
            if let Some((ix, iy, iw, ih)) = out.rect.intersect(req_x, req_y, req_w, req_h) {
                any_intersection = true;

                match Self::capture_output_region_rgba(&self.device, &self.context, out, ix, iy, iw, ih)? {
                    None => {
                        // 该输出没有新帧：不要让整体返回 None（否则前端会“保持上一帧”，看起来像裁剪/闪动）
                        // 这里保留黑底并继续拼接其他输出；若所有输出都超时，则仍返回 None 以保持上一帧。
                        had_timeout = true;
                        continue;
                    }
                    Some(seg) => {
                        if seg.is_empty() {
                            continue;
                        }
                        any_captured = true;

                        let off_x = (ix - req_x).max(0) as u32;
                        let off_y = (iy - req_y).max(0) as u32;
                        let seg_row_bytes = (iw * 4) as usize;
                        let out_row_bytes = (req_w * 4) as usize;

                        for row in 0..ih as usize {
                            let src_start = row * seg_row_bytes;
                            let dst_start = ((off_y as usize + row) * out_row_bytes) + (off_x as usize * 4);
                            out_rgba[dst_start..dst_start + seg_row_bytes]
                                .copy_from_slice(&seg[src_start..src_start + seg_row_bytes]);
                        }
                    }
                }
            }
        }

        if !any_intersection {
            return Err("Capture region out of bounds".to_string());
        }

        // 若本次所有相交输出都超时（没有任何新数据），返回 None 让前端保留上一帧，避免黑屏闪动
        if had_timeout && !any_captured {
            return Ok(None);
        }

        Ok(Some(RawRgbaFrame {
            width: req_w,
            height: req_h,
            rgba_base64: general_purpose::STANDARD.encode(&out_rgba),
        }))
    }
}

pub struct DxgiCaptureState {
    inner: Mutex<Option<DxgiDuplicator>>,
}

impl DxgiCaptureState {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(None),
        }
    }

    pub fn capture(&self, x: i32, y: i32, width: u32, height: u32) -> Result<Option<RawRgbaFrame>, String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "DxgiCaptureState lock poisoned".to_string())?;

        if guard.is_none() {
            *guard = Some(DxgiDuplicator::new().map_err(|e| format!("Init DXGI duplicator failed: {}", e))?);
        }

        if let Some(dup) = guard.as_mut() {
            match dup.capture_rgba_base64(x, y, width, height) {
                Ok(frame) => Ok(frame),
                Err(err) => {
                    // Access lost: rebuild once
                    if err.contains("access lost") {
                        *guard = Some(DxgiDuplicator::new().map_err(|e| format!("Reinit DXGI duplicator failed: {}", e))?);
                        if let Some(dup2) = guard.as_mut() {
                            return dup2.capture_rgba_base64(x, y, width, height);
                        }
                    }
                    Err(err)
                }
            }
        } else {
            Err("DXGI capturer unavailable".to_string())
        }
    }
}


