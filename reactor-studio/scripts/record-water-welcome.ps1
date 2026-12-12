# Rerecord a student guide using the local Kokoro model.
[CmdletBinding()]
param(
    [string]$Voice = 'af_heart',
    [string]$ModelDir = (Join-Path $PSScriptRoot '../.sites-runtime/welcome-voice'),
    [string]$PythonPath,
    [ValidateSet('welcome', 'distek', 'cytiva', 'distek-intro', 'cytiva-intro', 'distek-questions', 'cytiva-questions')][string]$Guide = 'welcome'
)
$ErrorActionPreference = 'Stop'
if (-not $PythonPath) {
    $PythonPath = Join-Path $ModelDir 'venv/Scripts/python.exe'
    if (-not (Test-Path -LiteralPath $PythonPath)) {
        $PythonPath = (Get-Command python -ErrorAction Stop).Source
    }
}
& $PythonPath (Join-Path $PSScriptRoot 'record-water-welcome.py') --model-dir $ModelDir --voice $Voice --guide $Guide
exit $LASTEXITCODE
