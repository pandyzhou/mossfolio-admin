$ErrorActionPreference = "Stop"
$forward = @(
  "-N", "-T", "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=30",
  "-o", "ForwardAgent=no", "-o", "StrictHostKeyChecking=yes",
  "-L", "127.0.0.1:18740:/opt/mossfolio-admin/run/admin/web.sock",
  "-L", "127.0.0.1:18741:/opt/mossfolio-admin/run/preview/web.sock",
  "greencloud"
)
$process = Start-Process -FilePath "ssh.exe" -ArgumentList $forward -NoNewWindow -PassThru
try {
  for ($i = 0; $i -lt 20; $i++) {
    if ($process.HasExited) {throw "SSH connection failed"}
    try {
      $res = Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:18740/api/state" -TimeoutSec 2
      if ($res.StatusCode -eq 200 -and !$process.HasExited) { break }
    } catch { Start-Sleep -Milliseconds 500 }
  }
  if ($i -eq 20) { throw "Admin is not responding" }
  Write-Host "Mossfolio - http://127.0.0.1:18740/   (Ctrl+C to disconnect)"
  Start-Process "http://127.0.0.1:18740/"
  $process.WaitForExit()
} finally {
  if (!$process.HasExited) { $process.Kill() }
}
