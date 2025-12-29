# 解除端口占用脚本
# 用法: .\free_port_cn.ps1 -Port 16543
# 强制终止: .\free_port_cn.ps1 -Port 16543 -Force

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

param(
    [Parameter(Mandatory=$false)]
    [int]$Port = 16543,
    
    [Parameter(Mandatory=$false)]
    [switch]$Force
)

Write-Host "正在检查端口 $Port 的占用情况..." -ForegroundColor Cyan

# 查找占用指定端口的进程
$connections = Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue

if ($connections) {
    # 获取所有占用该端口的进程 ID（去重）
    $processIds = $connections | Select-Object -ExpandProperty OwningProcess -Unique
    
    Write-Host "发现以下进程占用端口 $Port :" -ForegroundColor Yellow
    
    foreach ($pid in $processIds) {
        try {
            $process = Get-Process -Id $pid -ErrorAction Stop
            Write-Host "  PID: $pid | 进程名: $($process.ProcessName) | 路径: $($process.Path)" -ForegroundColor White
            
            if ($Force) {
                Write-Host "  正在强制终止进程 $pid ($($process.ProcessName))..." -ForegroundColor Red
                Stop-Process -Id $pid -Force -ErrorAction Stop
                Write-Host "  [OK] 进程 $pid 已终止" -ForegroundColor Green
            } else {
                Write-Host "  提示: 使用 -Force 参数可以自动终止这些进程" -ForegroundColor Gray
            }
        } catch {
            Write-Host "  警告: 无法获取进程 $pid 的信息: $_" -ForegroundColor Yellow
        }
    }
    
    if (-not $Force) {
        Write-Host ""
        Write-Host "要终止这些进程，请运行: .\free_port_cn.ps1 -Port $Port -Force" -ForegroundColor Cyan
    } else {
        Write-Host ""
        Write-Host "[OK] 端口 $Port 已释放" -ForegroundColor Green
    }
} else {
    Write-Host "[OK] 端口 $Port 未被占用" -ForegroundColor Green
}

# 等待一下，让端口完全释放
if ($Force -and $connections) {
    Start-Sleep -Seconds 1
    Write-Host ""
    Write-Host "端口状态检查..." -ForegroundColor Cyan
    $remaining = Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue
    if ($remaining) {
        Write-Host "警告: 端口可能仍在释放中，请稍候再试" -ForegroundColor Yellow
    } else {
        Write-Host "[OK] 端口 $Port 已完全释放" -ForegroundColor Green
    }
}

