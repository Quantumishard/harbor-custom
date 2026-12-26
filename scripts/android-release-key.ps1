<#
Creates Harbor's Android release key and stores it as GitHub secrets for tauri-build.yml. Run it once.

Android installs an update only when it is signed with the same key as the installed app, so a lost key
means everyone has to uninstall Harbor. Keep a copy of the key file and its password somewhere safe.
#>
param(
  [string]$Repo = 'HarborCommunity/Harbor',
  [string]$KeyPath = (Join-Path $env:USERPROFILE '.tauri\harbor-android.keystore'),
  # Creates the key without touching GitHub.
  [switch]$LocalOnly
)
$ErrorActionPreference = 'Stop'

function Read-Secret([string]$prompt) {
  $secure = Read-Host $prompt -AsSecureString
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}

$keytool = @(
  $(if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME 'bin\keytool.exe' })
  (Get-Command keytool -ErrorAction SilentlyContinue).Source
  (Get-ChildItem "$env:LOCALAPPDATA\HarborBuild\jdk-*\bin\keytool.exe" -ErrorAction SilentlyContinue).FullName
) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
if (-not $keytool) { throw 'keytool was not found. Install a JDK or set JAVA_HOME.' }

$exists = Test-Path -LiteralPath $KeyPath
if ($exists) { Write-Host "Using the existing key at $KeyPath" }
$password = Read-Secret $(if ($exists) { 'Password of the key' } else { 'Choose a password for the key (at least 12 letters, digits or signs)' })
if ($password -notmatch '^[\x21-\x7e]{12,}$') { throw 'Use at least 12 plain letters, digits or signs, without spaces.' }
if (-not $exists -and $password -cne (Read-Secret 'Type it again')) { throw 'The passwords differ.' }

$env:HARBOR_KEY_PASSWORD = $password
try {
  if (-not $exists) {
    New-Item -ItemType Directory -Force -Path (Split-Path $KeyPath) | Out-Null
    & $keytool -genkeypair -keystore $KeyPath -storetype PKCS12 -alias harbor -keyalg RSA -keysize 4096 `
      -validity 18250 -dname 'CN=Harbor, O=Harbor Community' -storepass:env HARBOR_KEY_PASSWORD
    if ($LASTEXITCODE -ne 0) { throw 'keytool could not create the key.' }
  }
  & $keytool -list -keystore $KeyPath -alias harbor -storepass:env HARBOR_KEY_PASSWORD | Out-Host
  if ($LASTEXITCODE -ne 0) { throw 'The key could not be opened with that password.' }

  if (-not $LocalOnly) {
    # Secrets go through stdin so they never appear in a command line.
    $OutputEncoding = New-Object System.Text.ASCIIEncoding
    [Convert]::ToBase64String([IO.File]::ReadAllBytes($KeyPath)) | gh secret set ANDROID_KEYSTORE_BASE64 --repo $Repo
    if ($LASTEXITCODE -ne 0) { throw 'GitHub did not accept the key.' }
    $password | gh secret set ANDROID_KEYSTORE_PASSWORD --repo $Repo
    if ($LASTEXITCODE -ne 0) { throw 'GitHub did not accept the password.' }
  }
}
finally { Remove-Item Env:HARBOR_KEY_PASSWORD -ErrorAction SilentlyContinue }

Write-Host ''
Write-Host "Done. Now copy $KeyPath and its password to a safe place outside this PC."
