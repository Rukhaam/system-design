$ErrorActionPreference = 'Stop'
$listenerPattern = '^\s*TCP\s+\S+:(3000|3001)\s+\S+\s+LISTENING\s+(\d+)\s*$'

function Get-PortListeners {
    $connections = netstat.exe -ano -p tcp
    if ($LASTEXITCODE -ne 0) {
        throw 'Could not list TCP listeners.'
    }

    foreach ($connection in $connections) {
        if ($connection -match $listenerPattern) {
            [pscustomobject]@{
                Port = [int]$Matches[1]
                ProcessId = [int]$Matches[2]
            }
        }
    }
}

$listeners = Get-PortListeners | Group-Object ProcessId
foreach ($listener in $listeners) {
    $ports = ($listener.Group.Port | Sort-Object -Unique) -join ', '
    $process = Get-Process -Id $listener.Name -ErrorAction SilentlyContinue
    if ($process) {
        Stop-Process -InputObject $process -Force
        Write-Output "Stopped process $($process.Id) listening on port(s) $ports."
    }
}

$remaining = @(Get-PortListeners)
if ($remaining.Count -gt 0) {
    $ports = ($remaining.Port | Sort-Object -Unique) -join ', '
    throw "TCP listeners are still active on port(s) $ports."
}

Write-Output 'Ports 3000 and 3001 are free of TCP listeners.'
