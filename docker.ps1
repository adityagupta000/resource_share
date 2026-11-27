param(
    [Parameter(Position = 0)]
    [string]$Command = "help"
)

$ComposeFile = Join-Path $PSScriptRoot "compose.yaml"

function Invoke-Compose {
    param([string[]]$ComposeArgs)

    & docker compose -f $ComposeFile @ComposeArgs
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
}

switch ($Command.ToLowerInvariant()) {
    "build" { Invoke-Compose @("build", "--no-cache") }
    "start" { Invoke-Compose @("up", "-d", "--build") }
    "stop" { Invoke-Compose @("down") }
    "restart" {
        Invoke-Compose @("down")
        Invoke-Compose @("up", "-d", "--build")
    }
    "logs" { Invoke-Compose @("logs", "-f") }
    "status" { Invoke-Compose @("ps") }
    "shell" { Invoke-Compose @("exec", "app", "/bin/sh") }
    "dev" {
        Set-Location $PSScriptRoot
        npm run dev
    }
    "help" {
        Write-Host "Usage: .\docker.ps1 <command>"
        Write-Host "  build   Build the production and worker images"
        Write-Host "  start   Build and start the local Compose stack"
        Write-Host "  stop    Stop the stack without deleting persistent data"
        Write-Host "  restart Rebuild and restart the stack"
        Write-Host "  logs    Follow service logs"
        Write-Host "  status  Show service status"
        Write-Host "  shell   Open a shell in the app container"
        Write-Host "  dev     Run the Next.js development server on the host"
    }
    default {
        Write-Error "Unknown command: $Command"
        exit 1
    }
}
