[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$WhisperExe,
    [Parameter(Mandatory)][string]$Model,
    [Parameter(Mandatory)][string]$Wave,
    [Parameter(Mandatory)][string]$Reference,
    [Parameter(Mandatory)][ValidateSet('pt', 'en')][string]$Language
)

$ErrorActionPreference = 'Stop'

function Get-LocalFile([string]$Path, [string]$Kind) {
    try {
        $file = Get-Item -LiteralPath $Path
        if ($file -isnot [IO.FileInfo] -or
            [IO.DriveInfo]::new($file.Directory.Root.FullName).DriveType -ne [IO.DriveType]::Fixed -or
            ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Invalid file'
        }
        for ($directory = $file.Directory; $directory; $directory = $directory.Parent) {
            if ($directory.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Invalid directory' }
        }
        return $file.FullName
    }
    catch {
        throw "Expected a regular local file for $Kind."
    }
}

function Get-ProbeWaveDuration([string]$Path) {
    try { $reader = [IO.BinaryReader]::new([IO.File]::OpenRead($Path)) }
    catch { throw 'Could not open the probe WAV.' }
    try {
        # The T038 probe writes a fixed RIFF header, 16 kHz mono 16-bit PCM.
        $header = $reader.ReadBytes(44)
        if ($header.Length -ne 44 -or
            [Text.Encoding]::ASCII.GetString($header, 0, 4) -ne 'RIFF' -or
            [Text.Encoding]::ASCII.GetString($header, 8, 8) -ne 'WAVEfmt ' -or
            [BitConverter]::ToUInt32($header, 16) -ne 16 -or
            [BitConverter]::ToUInt16($header, 20) -ne 1 -or
            [BitConverter]::ToUInt16($header, 22) -ne 1 -or
            [BitConverter]::ToUInt32($header, 24) -ne 16000 -or
            [BitConverter]::ToUInt32($header, 28) -ne 32000 -or
            [BitConverter]::ToUInt16($header, 32) -ne 2 -or
            [BitConverter]::ToUInt16($header, 34) -ne 16 -or
            [Text.Encoding]::ASCII.GetString($header, 36, 4) -ne 'data') {
            throw 'Expected the probe PCM WAV format.'
        }
        $bytes = [BitConverter]::ToUInt32($header, 40)
        if ($bytes -eq 0 -or $bytes -gt 60 * 32000 -or $bytes % 2 -ne 0 -or
            $bytes + 44 -ne $reader.BaseStream.Length -or
            [BitConverter]::ToUInt32($header, 4) -ne $bytes + 36) {
            throw 'Probe WAV has an invalid PCM payload.'
        }
        return $bytes / 32000.0
    }
    finally { $reader.Dispose() }
}

function Get-Words([string]$Value) {
    $normalized = $Value.Normalize().ToLowerInvariant()
    foreach ($match in [regex]::Matches($normalized, '[\p{L}\p{M}\p{Nd}]+')) {
        $match.Value
    }
}

function Get-WordEdits([string[]]$Expected, [string[]]$Actual) {
    $previous = [int[]]::new($Actual.Length + 1)
    $current = [int[]]::new($Actual.Length + 1)
    for ($j = 0; $j -le $Actual.Length; $j++) { $previous[$j] = $j }
    for ($i = 1; $i -le $Expected.Length; $i++) {
        $current[0] = $i
        for ($j = 1; $j -le $Actual.Length; $j++) {
            $substitution = $previous[$j - 1] + [int]($Expected[$i - 1] -cne $Actual[$j - 1])
            $insertionOrDeletion = [Math]::Min($current[$j - 1], $previous[$j]) + 1
            $current[$j] = [Math]::Min($substitution, $insertionOrDeletion)
        }
        $swap = $previous
        $previous = $current
        $current = $swap
    }
    return $previous[$Actual.Length]
}

$exeFile = Get-LocalFile $WhisperExe 'Whisper executable'
$modelFile = Get-LocalFile $Model 'model'
$waveFile = Get-LocalFile $Wave 'wave'
$referenceFile = Get-LocalFile $Reference 'reference'
$duration = Get-ProbeWaveDuration $waveFile
try {
    $expected = @(Get-Words ([IO.File]::ReadAllText($referenceFile, [Text.UTF8Encoding]::new($false, $true))))
}
catch {
    throw 'Could not read the UTF-8 reference.'
}

$process = [Diagnostics.Process]::new()
$process.StartInfo = [Diagnostics.ProcessStartInfo]@{
    FileName = $exeFile
    Arguments = ('-m "{0}" -f "{1}" -l {2} -ng -t 4 -nt -np' -f $modelFile, $waveFile, $Language)
    WorkingDirectory = [IO.Path]::GetDirectoryName($exeFile)
    UseShellExecute = $false
    CreateNoWindow = $true
    RedirectStandardOutput = $true
    RedirectStandardError = $true
    StandardOutputEncoding = [Text.Encoding]::UTF8
    StandardErrorEncoding = [Text.Encoding]::UTF8
}
$clock = [Diagnostics.Stopwatch]::StartNew()
$timeout = [TimeSpan]::FromMinutes(5)
$peak = 0L
$cpuMs = $null
$started = $false
try {
    try { $started = $process.Start() }
    catch { throw 'Whisper did not start.' }
    if (!$started) { throw 'Whisper did not start.' }
    $stdout = $process.StandardOutput.ReadToEndAsync()
    $stderr = $process.StandardError.ReadToEndAsync()
    while (!$process.WaitForExit(25)) {
        if ($clock.Elapsed -ge $timeout) { throw 'Whisper inference timed out.' }
        $process.Refresh()
        try { $peak = [Math]::Max($peak, $process.PeakWorkingSet64) }
        catch [InvalidOperationException] {}
        catch [ComponentModel.Win32Exception] {}
    }
    $process.WaitForExit()
    $clock.Stop()
    if ($process.ExitCode -ne 0) { throw "Whisper inference failed (exit $($process.ExitCode))." }
    try { $cpuMs = [Math]::Round($process.TotalProcessorTime.TotalMilliseconds, 2) }
    catch [InvalidOperationException] {}
    catch [ComponentModel.Win32Exception] {}
    $null = $stderr.GetAwaiter().GetResult()
    $actual = @(Get-Words ($stdout.GetAwaiter().GetResult()))
}
finally {
    if ($started -and !$process.HasExited) {
        try { $process.Kill() }
        catch [InvalidOperationException] {}
        $process.WaitForExit()
    }
    $process.Dispose()
}

$edits = Get-WordEdits $expected $actual
$wordErrorRate = $null
if ($expected.Count -gt 0) { $wordErrorRate = [Math]::Round($edits / $expected.Count, 4) }
[pscustomobject]@{
    language = $Language
    audioSeconds = [Math]::Round($duration, 4)
    referenceWords = $expected.Count
    hypothesisWords = $actual.Count
    wordEdits = $edits
    wordErrorRate = $wordErrorRate
    elapsedMs = [Math]::Round($clock.Elapsed.TotalMilliseconds, 2)
    realTimeFactor = [Math]::Round($clock.Elapsed.TotalSeconds / $duration, 4)
    cpuMs = $cpuMs
    sampledPeakWorkingSetBytes = if ($peak -gt 0) { $peak } else { $null }
}
