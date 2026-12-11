@echo off
chcp 65001 >nul
setlocal

rem ============================================================
rem  chatbox-custom - build unpacked (portable) package
rem  Output: dist\win-unpacked\ (win-x64) + dist\win-arm64-unpacked\ (if configured)
rem          dist\Chatbox-<version>-portable-win-<arch>.zip
rem  Usage:
rem    build-unpacked.bat            build + electron-builder --dir
rem    build-unpacked.bat --skip-build   skip pnpm build, package existing output
rem    build-unpacked.bat <extra args>   passed through to electron-builder
rem    (--skip-build may be combined; all other args go to electron-builder)
rem ============================================================

rem Project root: script lives at <repo>\CUSTOMIZATIONS\scripts\
set "ROOT=%~dp0..\.."
pushd "%ROOT%"

set "SKIP_BUILD="
set "EXTRA_ARGS="
if /I "%~1"=="--skip-build" (
  set "SKIP_BUILD=1"
  shift
)
:ParseArgs
if "%~1"=="" goto :ArgsDone
set "EXTRA_ARGS=%EXTRA_ARGS% %~1"
shift
goto :ParseArgs
:ArgsDone

for /f "usebackq delims=" %%V in (`powershell -NoProfile -Command "(Get-Content -Raw 'release\app\package.json' | ConvertFrom-Json).version"`) do set "APP_VERSION=%%V"
if "%APP_VERSION%"=="" (
  echo [ERROR] Could not read version from release\app\package.json.
  goto :VersionFailed
)

echo ============================================================
echo  Build unpacked ^| project : %CD%
echo                     output : dist\win-unpacked\ + portable zip
echo                     mode   : electron-builder --dir
echo ============================================================

where pnpm >nul 2>&1
if errorlevel 1 goto :NoPnpm

rem 7za shim check (CUSTOM-20260902-003): on machines without symlink
rem permission, extracting the winCodeSign cache aborts packaging.
rem Presence of 7za-real.exe means the shim is installed.
if not exist "node_modules\7zip-bin\win\x64\7za-real.exe" (
  if exist "node_modules\7zip-bin\win\x64\7za.exe" (
    if exist "CUSTOMIZATIONS\scripts\7za-shim.exe" (
      echo [INFO] installing 7za shim...
      move /Y "node_modules\7zip-bin\win\x64\7za.exe" "node_modules\7zip-bin\win\x64\7za-real.exe" >nul
      copy /Y "CUSTOMIZATIONS\scripts\7za-shim.exe" "node_modules\7zip-bin\win\x64\7za.exe" >nul
    ) else (
      echo [WARN] 7za shim missing; if packaging fails during winCodeSign extraction, install it per registry.md CUSTOM-20260902-003.
    )
  ) else (
    echo [ERROR] node_modules\7zip-bin\win\x64\7za.exe not found. Run pnpm install first.
    goto :Fail
  )
) else (
  echo [INFO] 7za shim already installed.
)

rem Kill resident instances so output files are not locked
echo Stopping any running Chatbox instances...
taskkill /IM Chatbox.exe /F >nul 2>&1

if not "%SKIP_BUILD%"=="1" (
  echo.
  echo [1/2] Building main + preload + renderer...
  call pnpm run build
  if errorlevel 1 goto :BuildFailed
) else (
  echo.
  echo [1/2] Skipping build ^(--skip-build^).
)

echo.
echo [2/2] electron-builder --dir ...
rem Remove previous unpacked outputs first: if electron-builder fails, stale
rem artifacts from an older version must not be mistaken for this run's output.
if exist "dist\win-unpacked" rmdir /S /Q "dist\win-unpacked"
if exist "dist\win-arm64-unpacked" rmdir /S /Q "dist\win-arm64-unpacked"
rem UPDATE_CHANNEL: electron-builder.yml publish.channel uses ${env:UPDATE_CHANNEL};
rem pin it to alpha so --publish never does not abort on the missing env var.
rem Retry loop (CUSTOM-20260903-009): antivirus (e.g. Huorong) scans the freshly
rem written Chatbox.exe and briefly locks it; rcedit then fails with
rem "Unable to commit changes". electron-builder's 3 quick retries fall inside
rem the scan window, so retry the whole builder run with a backoff instead.
set "EB_TRIES=0"
:PackageRun
rem --dir builds the host architecture (x64) by default; pass --arm64 via
rem EXTRA_ARGS if an arm64 unpacked directory is also required.
call npx cross-env UPDATE_CHANNEL=alpha electron-builder build --publish never --dir --win -c.directories.output=dist %EXTRA_ARGS%
if not errorlevel 1 goto :PackageDone
set /a EB_TRIES+=1
if %EB_TRIES% GEQ 3 goto :PackageFailed
echo [WARN] electron-builder failed ^(try %EB_TRIES%/3^). Antivirus may be scanning the output; waiting 15s before retry...
rem Use the Windows timeout explicitly: Git Bash / MSYS may put GNU timeout.exe
rem first on PATH, which rejects the "/t" flag.
"%SystemRoot%\System32\timeout.exe" /t 15 /nobreak >nul
goto :PackageRun
:PackageDone

echo.
echo ============================================================
echo  Output:
echo ============================================================
set "FOUND=0"
if exist "dist\win-unpacked\Chatbox.exe" (
  set "FOUND=1"
  echo   win-unpacked : %CD%\dist\win-unpacked\Chatbox.exe
) else (
  echo   [WARN] dist\win-unpacked\Chatbox.exe not found
)
if exist "dist\win-arm64-unpacked\Chatbox.exe" (
  set "FOUND=1"
  echo   win-arm64-unpacked : %CD%\dist\win-arm64-unpacked\Chatbox.exe
)
if "%FOUND%"=="0" (
  echo.
  echo [FAILED] No unpacked output was produced under dist.
  echo          Check electron-builder output above and the win target in electron-builder.yml.
  goto :PackageFailed
)

if exist "dist\win-unpacked\Chatbox.exe" (
  if exist "dist\Chatbox-%APP_VERSION%-portable-win-x64.zip" del /F /Q "dist\Chatbox-%APP_VERSION%-portable-win-x64.zip"
  echo [PACK] Creating dist\Chatbox-%APP_VERSION%-portable-win-x64.zip
  powershell -NoProfile -Command "Compress-Archive -Path 'dist\win-unpacked\*' -DestinationPath 'dist\Chatbox-%APP_VERSION%-portable-win-x64.zip' -Force"
  if errorlevel 1 (
    echo [FAILED] Could not create dist\Chatbox-%APP_VERSION%-portable-win-x64.zip
    goto :PackageFailed
  )
  echo   portable-x64 : %CD%\dist\Chatbox-%APP_VERSION%-portable-win-x64.zip
)
if exist "dist\win-arm64-unpacked\Chatbox.exe" (
  if exist "dist\Chatbox-%APP_VERSION%-portable-win-arm64.zip" del /F /Q "dist\Chatbox-%APP_VERSION%-portable-win-arm64.zip"
  echo [PACK] Creating dist\Chatbox-%APP_VERSION%-portable-win-arm64.zip
  powershell -NoProfile -Command "Compress-Archive -Path 'dist\win-arm64-unpacked\*' -DestinationPath 'dist\Chatbox-%APP_VERSION%-portable-win-arm64.zip' -Force"
  if errorlevel 1 (
    echo [FAILED] Could not create dist\Chatbox-%APP_VERSION%-portable-win-arm64.zip
    goto :PackageFailed
  )
  echo   portable-arm64 : %CD%\dist\Chatbox-%APP_VERSION%-portable-win-arm64.zip
)

echo.
echo [SUCCESS] unpacked build finished.
popd
exit /b 0

:VersionFailed
echo.
echo [FAILED] Could not determine the application version.
popd
exit /b 1

:NoPnpm
echo [ERROR] pnpm CLI not found. Install Node.js 20-22 and pnpm first.
popd
exit /b 1

:BuildFailed
echo.
echo [FAILED] pnpm run build failed.
popd
exit /b 1

:PackageFailed
echo.
echo [FAILED] electron-builder packaging failed.
popd
exit /b 1
