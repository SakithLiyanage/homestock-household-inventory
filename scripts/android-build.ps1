<#
  Builds the Android app on Windows.
  React Native's C++ libraries create file paths longer than Windows' 260-character limit
  when the project sits in a deep folder. While building, this maps the scratch folder
  .cxx-build to a short drive letter (no admin rights) and removes the mapping afterwards.

    npm run build:android                 debug build for the connected emulator/phone
    npm run build:android -- -Install     also install it
    npm run build:android -- -Release     release APK for phones (needs EXPO_PUBLIC_API_URL)
    npm run build:android -- -Lan         test APK that uses the server on this computer over the same Wi-Fi
    npm run build:android -- -Clean       regenerate the native project first (after changing app.json)
#>
param([switch]$Release, [switch]$Lan, [switch]$Install, [switch]$Clean, [string]$Abi = "")
$ErrorActionPreference = "Stop"
if ($Lan) {
  $Release = $true
  $ip = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | Select-Object -First 1).IPv4Address.IPAddress
  if (-not $ip) { throw "This computer is not connected to a network" }
  $env:EXPO_PUBLIC_API_URL = "http://${ip}:4000"
  Write-Host "The app will use $env:EXPO_PUBLIC_API_URL"
}
if ($Release -and -not $Lan -and "$env:EXPO_PUBLIC_API_URL" -notmatch "^(https://|http://10\.0\.2\.2)") { throw "Set EXPO_PUBLIC_API_URL to your server's https:// address first. See docs/DEPLOYMENT.md" }
$root = (Resolve-Path "$PSScriptRoot\..").Path.TrimEnd("\")
$scratch = "$root\.cxx-build"
New-Item -ItemType Directory -Force $scratch | Out-Null

$overlay = "$root\android\app\src\release"

$used = (Get-PSDrive -PSProvider FileSystem).Name
$letter = "H", "J", "K", "Q", "W", "X", "Y" | Where-Object { $used -notcontains $_ } | Select-Object -First 1
if (-not $letter) { throw "No free drive letter" }
subst "${letter}:" $scratch
if ($LASTEXITCODE -ne 0) { throw "Could not map ${letter}:" }
try {
  if (-not $env:JAVA_HOME) { $env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr" }
  $env:HOMESTOCK_CXX_DIR = "${letter}:/"
  Set-Location $root
  if ($Clean -or -not (Test-Path "$root\android\gradlew.bat")) {
    $env:CI = "1"
    npx expo prebuild --platform android --clean --no-install
    if ($LASTEXITCODE -ne 0) { throw "prebuild failed" }
  }
  if (-not $Abi) {
    $Abi = "arm64-v8a,armeabi-v7a"
    if (-not $Release) {
      $device = (& adb shell getprop ro.product.cpu.abi)
      if ($device) { $Abi = "$device".Trim() }
    }
  }
  if ($Lan) {
    # Unencrypted traffic is allowed to this computer only, and only in this test build.
    New-Item -ItemType Directory -Force "$overlay\res\xml" | Out-Null
    [IO.File]::WriteAllText("$overlay\AndroidManifest.xml", '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:networkSecurityConfig="@xml/lan_test" /></manifest>')
    [IO.File]::WriteAllText("$overlay\res\xml\lan_test.xml", "<network-security-config><domain-config cleartextTrafficPermitted=`"true`"><domain includeSubdomains=`"false`">$ip</domain></domain-config></network-security-config>")
  }
  $variant = if ($Release) { "Release" } else { "Debug" }
  Set-Location "$root\android"
  & .\gradlew.bat "app:assemble$variant" "-PreactNativeArchitectures=$Abi" --console=plain
  if ($LASTEXITCODE -ne 0) { throw "Gradle build failed" }
  $apk = "$root\android\app\build\outputs\apk\$($variant.ToLower())\app-$($variant.ToLower()).apk"
  Write-Host "Built $apk"
  if ($Install) { & adb install -r $apk }
}
finally {
  Set-Location $root
  if ($Lan -and (Test-Path $overlay)) { Remove-Item -Recurse -Force $overlay }
  subst "${letter}:" /D
}
