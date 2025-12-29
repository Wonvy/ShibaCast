# 检查日志文件脚本
$logDir = "$env:APPDATA\shibacast\logs"
$today = Get-Date -Format "yyyy-MM-dd"
$logFile = Join-Path $logDir "shibacast_$today.log"

Write-Host "检查日志目录: $logDir"
Write-Host "日志文件: $logFile"
Write-Host ""

if (Test-Path $logDir) {
    $logFiles = Get-ChildItem "$logDir\*.log" -ErrorAction SilentlyContinue
    if ($logFiles) {
        Write-Host "找到 $($logFiles.Count) 个日志文件:"
        $logFiles | Sort-Object LastWriteTime -Descending | ForEach-Object {
            Write-Host "  - $($_.Name) ($($_.Length) 字节, 最后修改: $($_.LastWriteTime))"
        }
        Write-Host ""
        Write-Host "=== 最新的日志文件内容（最后 50 行）==="
        $latestLog = $logFiles | Sort-Object LastWriteTime -Descending | Select-Object -First 1
        Get-Content $latestLog.FullName -Tail 50
    } else {
        Write-Host "日志目录存在但没有找到日志文件"
        Write-Host "可能应用还没有运行，或者日志初始化失败"
    }
} else {
    Write-Host "日志目录不存在"
    Write-Host "可能应用还没有运行，或者日志初始化失败"
    Write-Host ""
    Write-Host "提示：运行应用后，日志文件会自动创建"
}





