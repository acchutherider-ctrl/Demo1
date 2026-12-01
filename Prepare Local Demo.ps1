$ErrorActionPreference = "Stop"
$envFile = Join-Path $PSScriptRoot ".env.local"
$lines = [System.Collections.Generic.List[string]]::new()

if (Test-Path -LiteralPath $envFile) {
    foreach ($line in [System.IO.File]::ReadAllLines($envFile)) {
        if ($line -notmatch '^\s*LOCAL_DEMO_MODE\s*=') {
            $lines.Add($line)
        }
    }
}

$values = [ordered]@{
    "NEXT_PUBLIC_SITE_URL" = "http://127.0.0.1:3000"
    "LOCAL_DEMO_MODE" = "true"
}
foreach ($key in @("RATE_LIMIT_SECRET", "BOOKING_TOKEN_SECRET", "ANALYTICS_HASH_SALT")) {
    if (-not ($lines | Where-Object { $_ -match "^\s*$key\s*=" })) {
        $bytes = New-Object byte[] 48
        $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
        $generator.GetBytes($bytes)
        $generator.Dispose()
        $secret = [Convert]::ToBase64String($bytes).TrimEnd("=").Replace("+", "-").Replace("/", "_")
        $values[$key] = $secret
    }
}

$aadhaarKeyLine = $lines | Where-Object { $_ -match '^\s*AADHAAR_ENCRYPTION_KEY\s*=' } | Select-Object -First 1
if (-not $aadhaarKeyLine -or $aadhaarKeyLine -notmatch '=\s*[0-9a-fA-F]{64}\s*$') {
    $lines.RemoveAll([Predicate[string]]{ param($line) $line -match '^\s*AADHAAR_ENCRYPTION_KEY\s*=' })
    $bytes = New-Object byte[] 32
    $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $generator.GetBytes($bytes)
    $generator.Dispose()
    $values["AADHAAR_ENCRYPTION_KEY"] = [BitConverter]::ToString($bytes).Replace("-", "").ToLowerInvariant()
}

foreach ($key in @("NEXT_PUBLIC_SITE_URL", "LOCAL_DEMO_MODE")) {
    if (-not ($lines | Where-Object { $_ -match "^\s*$key\s*=" })) {
        $lines.Add("$key=$($values[$key])")
    }
}
foreach ($key in @("RATE_LIMIT_SECRET", "BOOKING_TOKEN_SECRET", "ANALYTICS_HASH_SALT")) {
    if ($values.Contains($key)) {
        $lines.Add("$key=$($values[$key])")
    }
}
if ($values.Contains("AADHAAR_ENCRYPTION_KEY")) {
    $lines.Add("AADHAAR_ENCRYPTION_KEY=$($values['AADHAAR_ENCRYPTION_KEY'])")
}

$encoding = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllLines($envFile, $lines, $encoding)
