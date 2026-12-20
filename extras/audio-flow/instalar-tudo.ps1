# Instala ou atualiza o PhoneBox oficial e o Fluxo de áudio, com tudo de que precisam. Rodar de novo conserta ou atualiza.
#   irm https://raw.githubusercontent.com/zezindascostaoca/phonebox/main/extras/audio-flow/instalar-tudo.ps1 | iex
# Sem BOM de propósito: o "irm | iex" do PowerShell 5.1 não aceita.

function Install-Tudo {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue' # a barra de progresso deixa os downloads muito lentos no PowerShell 5.1
    function Write-Passo([string]$Texto) { Write-Host "`n==> $Texto" -ForegroundColor Cyan }
    function Install-Pacote([string]$Id) {
        winget install --id $Id --exact --source winget --accept-package-agreements --accept-source-agreements | Out-Host
        # o PATH desta janela é de antes da instalação
        $env:Path = ('Machine', 'User' | ForEach-Object { [Environment]::GetEnvironmentVariable('Path', $_) }) -join ';'
    }
    function Test-Node { (Get-Command node -ErrorAction SilentlyContinue) -and [int]((node --version) -replace '^v(\d+).*', '$1') -ge 22 }
    function Test-SoundVolumeView { Test-Path "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\NirSoft.SoundVolumeView*\SoundVolumeView.exe" }

    Write-Passo 'PhoneBox (instalador oficial)'
    # o oficial recusa janelas de administrador; na conta Administrador do Windows (SID -500) não existe outro tipo
    $opcoes = @{ AllowAdministrator = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value.EndsWith('-500') }
    & ([scriptblock]::Create((Invoke-RestMethod 'https://raw.githubusercontent.com/ersinkoc/phonebox/main/setup.ps1'))) @opcoes

    Write-Passo 'Programas que o Fluxo de áudio usa'
    if (-not (Test-Node)) { Install-Pacote 'OpenJS.NodeJS.LTS' }
    if (-not (Test-Node)) { throw 'O Node.js 22 ou mais novo não ficou disponível. Instale por https://nodejs.org e rode de novo.' }
    if (-not (Test-SoundVolumeView)) { Install-Pacote 'NirSoft.SoundVolumeView' }
    if (-not (Test-SoundVolumeView)) { throw 'O SoundVolumeView não foi instalado. Rode: winget install NirSoft.SoundVolumeView' }
    Write-Host '    OK'

    Write-Passo 'Fluxo de áudio'
    $no_ar = $false
    for ($i = 0; $i -lt 60 -and -not $no_ar; $i++) {
        try {
            $porta = (Get-Content "$env:APPDATA\PhoneBox\running-port" -Raw).Trim()
            $no_ar = [bool](Invoke-RestMethod "http://127.0.0.1:$porta/api/info" -TimeoutSec 2).version
        } catch { Start-Sleep -Seconds 1 }
    }
    if (-not $no_ar) { throw 'O PhoneBox não está aberto. Abra-o pelo menu Iniciar e rode de novo.' }

    $temp = Join-Path ([IO.Path]::GetTempPath()) ('fluxo-de-audio-' + [guid]::NewGuid())
    $pasta = "$env:LOCALAPPDATA\PhoneBox\audio-flow"
    New-Item -ItemType Directory $temp | Out-Null
    try {
        # baixa tudo antes de trocar qualquer arquivo
        $arquivos = Invoke-RestMethod 'https://api.github.com/repos/zezindascostaoca/phonebox/contents/extras/audio-flow?ref=main'
        foreach ($a in $arquivos) { Invoke-WebRequest -UseBasicParsing $a.download_url -OutFile (Join-Path $temp $a.name) }
        New-Item -ItemType Directory -Force $pasta | Out-Null
        Copy-Item "$temp\*" $pasta -Force
    } finally { Remove-Item $temp -Recurse -Force }
    node "$pasta\install.mjs" | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'A instalação do Fluxo de áudio falhou. Veja a mensagem acima.' }
    Write-Host "`nPronto: PhoneBox e Fluxo de áudio instalados." -ForegroundColor Green
}

# tudo roda daqui, para um download cortado no meio não executar metade
try { Install-Tudo } catch { Write-Host "`nParou: $($_.Exception.Message)" -ForegroundColor Red }
