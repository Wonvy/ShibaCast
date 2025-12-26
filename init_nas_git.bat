@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

:: ============ 配置区域（根据需要修改） ============
set NAS_HOST=10.0.0.10
set NAS_USER=admin
set SSH_PORT=22
set NAS_GIT_ROOT=/volume1/github
:: ================================================

:: 获取当前目录名作为仓库名
for %%I in (.) do set "REPO_NAME=%%~nxI"
set "REPO_PATH=%NAS_GIT_ROOT%/%REPO_NAME%.git"
set "REMOTE_URL=ssh://%NAS_USER%@%NAS_HOST%%REPO_PATH%"

echo ============================================
echo    自动初始化Git并推送到NAS
echo ============================================
echo 仓库名: %REPO_NAME%
echo 远程URL: %REMOTE_URL%
echo.

:: 1. 初始化本地Git仓库
if not exist ".git" (
    echo [1/5] 初始化本地Git仓库...
    git init
    if errorlevel 1 goto :error
) else (
    echo [1/5] Git仓库已存在，跳过初始化
)

:: 2. 在NAS上创建裸仓库
echo [2/5] 在NAS上创建远程仓库...
ssh -p %SSH_PORT% %NAS_USER%@%NAS_HOST% "mkdir -p %REPO_PATH% && cd %REPO_PATH% && (test -f HEAD || git init --bare)"
if errorlevel 1 (
    echo [警告] SSH连接失败，请确保已配置SSH密钥
    goto :error
)

:: 3. 配置远程仓库
echo [3/5] 配置远程仓库...
git remote get-url origin >nul 2>&1
if not errorlevel 1 (
    git remote set-url origin "%REMOTE_URL%"
) else (
    git remote add origin "%REMOTE_URL%"
)

:: 4. 检查本地是否有提交
echo [4/5] 检查本地提交...
git rev-parse HEAD >nul 2>&1
if errorlevel 1 (
    echo [错误] 本地没有任何提交，请先手动提交后再运行
    goto :error
)

:: 5. 推送到NAS
echo [5/5] 推送到NAS...
git branch -M main

:: 检查远程是否已有内容
git ls-remote --heads origin main >nul 2>&1
if not errorlevel 1 (
    echo [警告] 远程仓库已存在main分支，跳过推送以保护远程数据
    echo 如需覆盖，请手动执行: git push -u origin main --force
    goto :verify
)

git push -u origin main
if errorlevel 1 (
    echo [错误] 推送失败
    goto :error
)

:verify

:: 6. 验证推送结果
echo.
echo [验证] 检查远程仓库...
for /f "tokens=*" %%i in ('ssh %NAS_USER%@%NAS_HOST% "cd %REPO_PATH% && git log main --oneline -1 2>&1"') do set "REMOTE_LOG=%%i"
if defined REMOTE_LOG (
    echo [成功] 远程仓库最新提交: %REMOTE_LOG%
    echo.
    echo ============================================
    echo    完成! 仓库已成功推送到NAS
    echo ============================================
) else (
    echo [失败] 无法验证远程仓库
    goto :error
)
goto :end

:error
echo.
echo [错误] 操作失败
echo.
echo 请确保:
echo   1. 已配置SSH密钥: ssh-keygen 然后 ssh-copy-id %NAS_USER%@%NAS_HOST%
echo   2. NAS已开启SSH服务
echo   3. 已安装Git Server套件

:end
echo.
pause
