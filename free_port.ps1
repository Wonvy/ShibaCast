# Free Port Script
# Usage: .\free_port.ps1 -Port 16543
# Force kill: .\free_port.ps1 -Port 16543 -Force

param(
    [Parameter(Mandatory=$false)]
    [int]$Port = 16543,
    
    [Parameter(Mandatory=$false)]
    [switch]$Force
)

Write-Host "Checking port $Port ..." -ForegroundColor Cyan

# Find processes using the specified port
$connections = Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue

if ($connections) {
    # Get all unique process IDs using this port
    $processIds = $connections | Select-Object -ExpandProperty OwningProcess -Unique
    
    Write-Host "Found processes using port $Port :" -ForegroundColor Yellow
    
    foreach ($pid in $processIds) {
        try {
            $process = Get-Process -Id $pid -ErrorAction Stop
            Write-Host "  PID: $pid | Name: $($process.ProcessName) | Path: $($process.Path)" -ForegroundColor White
            
            if ($Force) {
                Write-Host "  Killing process $pid ($($process.ProcessName))..." -ForegroundColor Red
                Stop-Process -Id $pid -Force -ErrorAction Stop
                Write-Host "  [OK] Process $pid terminated" -ForegroundColor Green
            } else {
                Write-Host "  Tip: Use -Force parameter to kill these processes" -ForegroundColor Gray
            }
        } catch {
            Write-Host "  Warning: Cannot get info for process $pid : $_" -ForegroundColor Yellow
        }
    }
    
    if (-not $Force) {
        Write-Host ""
        Write-Host "To kill these processes, run: .\free_port.ps1 -Port $Port -Force" -ForegroundColor Cyan
    } else {
        Write-Host ""
        Write-Host "[OK] Port $Port released" -ForegroundColor Green
    }
} else {
    Write-Host "[OK] Port $Port is not in use" -ForegroundColor Green
}

# Wait a bit for port to be fully released
if ($Force -and $connections) {
    Start-Sleep -Seconds 1
    Write-Host ""
    Write-Host "Checking port status..." -ForegroundColor Cyan
    $remaining = Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue
    if ($remaining) {
        Write-Host "Warning: Port may still be releasing, please wait" -ForegroundColor Yellow
    } else {
        Write-Host "[OK] Port $Port fully released" -ForegroundColor Green
    }
}
