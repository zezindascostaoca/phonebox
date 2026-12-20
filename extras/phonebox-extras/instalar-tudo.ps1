# Instala ou atualiza o PhoneBox oficial e o PhoneBox Extras, com tudo de que precisam. Rodar de novo conserta ou atualiza.
#   irm https://raw.githubusercontent.com/zezindascostaoca/phonebox/main/extras/phonebox-extras/instalar-tudo.ps1 | iex
# Sem BOM de propósito: o "irm | iex" do PowerShell 5.1 não aceita.

function Install-Tudo {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue' # a barra de progresso deixa os downloads muito lentos no PowerShell 5.1
    [Console]::OutputEncoding = [Text.Encoding]::UTF8
    function Write-Passo([string]$Texto) { Write-Host "`n==> $Texto" -ForegroundColor Cyan }
    function Test-SoundVolumeView { Test-Path "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\NirSoft.SoundVolumeView*\SoundVolumeView.exe" }

    Write-Passo 'PhoneBox (instalador oficial)'
    # o oficial recusa janelas de administrador; na conta Administrador do Windows (SID -500) não existe outro tipo
    $opcoes = @{ AllowAdministrator = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value.EndsWith('-500') }
    & ([scriptblock]::Create((Invoke-RestMethod 'https://raw.githubusercontent.com/ersinkoc/phonebox/main/setup.ps1'))) @opcoes

    Write-Passo 'SoundVolumeView (usado pelo Fluxo de áudio)'
    if (-not (Test-SoundVolumeView)) {
        winget install --id NirSoft.SoundVolumeView --exact --source winget --accept-package-agreements --accept-source-agreements | Out-Host
    }
    if (-not (Test-SoundVolumeView)) { throw 'O SoundVolumeView não foi instalado. Rode: winget install NirSoft.SoundVolumeView' }
    Write-Host '    OK'

    Write-Passo 'PhoneBox Extras'
    $no_ar = $false
    for ($i = 0; $i -lt 60 -and -not $no_ar; $i++) {
        try {
            $porta = (Get-Content "$env:APPDATA\PhoneBox\running-port" -Raw).Trim()
            $no_ar = [bool](Invoke-RestMethod "http://127.0.0.1:$porta/api/info" -TimeoutSec 2).version
        } catch { Start-Sleep -Seconds 1 }
    }
    if (-not $no_ar) { throw 'O PhoneBox não está aberto. Abra-o pelo menu Iniciar e rode de novo.' }

    $temp = Join-Path ([IO.Path]::GetTempPath()) ('phonebox-extras-' + [guid]::NewGuid())
    $pasta = "$env:LOCALAPPDATA\PhoneBox\extras"
    $exe = "$pasta\phonebox-extras.exe"
    New-Item -ItemType Directory $temp | Out-Null
    try {
        # baixa, confere e extrai antes de trocar qualquer arquivo
        $pacote = (Invoke-RestMethod 'https://api.github.com/repos/zezindascostaoca/phonebox/releases/latest').assets | Where-Object name -eq 'phonebox-extras.zip'
        if (-not $pacote) { throw 'Não achei o pacote do PhoneBox Extras no GitHub.' }
        Invoke-WebRequest -UseBasicParsing $pacote.browser_download_url -OutFile "$temp\pacote.zip"
        if ($pacote.digest -ne 'sha256:' + (Get-FileHash "$temp\pacote.zip" -Algorithm SHA256).Hash.ToLower()) { throw 'O download veio danificado. Rode de novo.' }
        Expand-Archive "$temp\pacote.zip" "$temp\novo"
        if (Test-Path $exe) {
            Start-Process $exe parar -Wait
            Get-Process phonebox-extras -ErrorAction SilentlyContinue | Where-Object Path -eq $exe | Wait-Process -Timeout 15
        }
        New-Item -ItemType Directory -Force $pasta | Out-Null
        Copy-Item "$temp\novo\*" $pasta -Recurse -Force # os seus módulos e a pasta dados ficam
    } finally { Remove-Item $temp -Recurse -Force }
    & $exe instalar | Tee-Object -Variable saida | Out-Host
    if (-not ($saida -match '^Instalado')) { throw 'A instalação do PhoneBox Extras falhou. Veja a mensagem acima.' }
    Start-Process $exe
    Write-Host "`nPronto: PhoneBox e PhoneBox Extras instalados." -ForegroundColor Green
}

# tudo roda daqui, para um download cortado no meio não executar metade
try { Install-Tudo } catch { Write-Host "`nParou: $($_.Exception.Message)" -ForegroundColor Red }
