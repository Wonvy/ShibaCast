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

    fn contains_point(&self, x: i32, y: i32) -> bool {
        x >= self.left && x < self.right && y >= self.top && y < self.bottom
    }

    fn clamp_region(&self, x: i32, y: i32, w: u32, h: u32) -> (i32, i32, u32, u32) {
        let mut x0 = x;
        let mut y0 = y;
        let mut w0 = w as i32;
        let mut h0 = h as i32;

        // clamp start
        if x0 < self.left {
            w0 -= self.left - x0;
            x0 = self.left;
        }
        if y0 < self.top {
            h0 -= self.top - y0;
            y0 = self.top;
        }

        // clamp end
        let max_w = self.right - x0;
        let max_h = self.bottom - y0;
        if w0 > max_w {
            w0 = max_w;
        }
        if h0 > max_h {
            h0 = max_h;
        }

        let w_out = if w0 <= 0 { 0 } else { w0 as u32 };
        let h_out = if h0 <= 0 { 0 } else { h0 as u32 };
        (x0, y0, w_out, h_out)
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

    fn pick_output_index(&self, x: i32, y: i32) -> usize {
        self.outputs
            .iter()
            .position(|o| o.rect.contains_point(x, y))
            .unwrap_or(0)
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

        let idx = self.pick_output_index(x, y);
        let out = &mut self.outputs[idx];

        let (x, y, width, height) = out.rect.clamp_region(x, y, width, height);
        if width == 0 || height == 0 {
            return Err("Capture region out of bounds".to_string());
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
            self.device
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
            self.context.CopySubresourceRegion(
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
            self.context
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
            self.context.Unmap(&staging, 0);
        }

        Ok(Some(RawRgbaFrame {
            width,
            height,
            rgba_base64: general_purpose::STANDARD.encode(&rgba),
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


