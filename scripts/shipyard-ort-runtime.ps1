#Requires -Version 5.1
function Stage-OrtRuntimeDlls {
  param([Parameter(Mandatory = $true)][string]$ReleaseDir)

  $runtimePattern = '^(?:onnxruntime.*|DirectML)\.dll$'
  $runtimeDlls = @(Get-ChildItem -LiteralPath $ReleaseDir -File -Filter '*.dll' |
    Where-Object { $_.Name -match $runtimePattern })
  # ort-sys symlinks its DLLs into release/ from its download cache when it may, so Shipyard needs real copies.
  foreach ($dll in $runtimeDlls | Where-Object { $_.LinkType }) {
    $staged = "$($dll.FullName).staged"
    Copy-Item -LiteralPath $dll.FullName -Destination $staged -Force
    Remove-Item -LiteralPath $dll.FullName -Force
    Move-Item -LiteralPath $staged -Destination $dll.FullName
  }

  $runtimeDlls = @(Get-ChildItem -LiteralPath $ReleaseDir -File -Filter '*.dll' |
    Where-Object { $_.Name -match $runtimePattern })
  # ONNX Runtime is linked statically, but harbor.exe imports DirectML.dll from the same ort-sys archive.
  if (-not ($runtimeDlls | Where-Object { $_.Name -ieq 'DirectML.dll' -and $_.Length -gt 0 })) {
    throw 'Sidecar Core did not stage a valid DirectML.dll'
  }
  $emptyDlls = @($runtimeDlls | Where-Object { $_.Length -le 0 })
  if ($emptyDlls.Count -gt 0) {
    throw "Sidecar Core staged an empty runtime DLL: $($emptyDlls[0].Name)"
  }
}
