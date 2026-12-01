$url = "http://127.0.0.1:3000"
$deadline = (Get-Date).AddMinutes(2)

while ((Get-Date) -lt $deadline) {
    try {
        $response = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2
        if ($response.StatusCode -eq 200) {
            Start-Process $url
            exit 0
        }
    } catch {
        Start-Sleep -Seconds 1
    }
}

exit 1
