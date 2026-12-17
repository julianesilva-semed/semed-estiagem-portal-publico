param([switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd([IO.Path]::DirectorySeparatorChar)
$rootPrefix = $root + [IO.Path]::DirectorySeparatorChar
$listener = $null
foreach ($port in 8766..8799) {
    $candidate = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $port)
    try { $candidate.Start(); $listener = $candidate; break }
    catch { $candidate.Stop() }
}
if (-not $listener) { throw 'Nao foi encontrada uma porta livre entre 8766 e 8799.' }
$url = "http://127.0.0.1:$port/"
$crlf = "`r`n"

function Send-Response($stream, [int]$status, [string]$reason, [string]$type, [byte[]]$body) {
    $header = "HTTP/1.1 $status $reason$crlf" +
        "Content-Type: $type$crlf" +
        "Content-Length: $($body.Length)$crlf" +
        "Connection: close$crlf" +
        "Cache-Control: no-store$crlf$crlf"
    $bytes = [Text.Encoding]::ASCII.GetBytes($header)
    $stream.Write($bytes, 0, $bytes.Length)
    if ($body.Length) { $stream.Write($body, 0, $body.Length) }
}

Write-Host "Portal 360 aberto em $url"
Write-Host 'Mantenha esta janela aberta durante a visualizacao. Pressione Ctrl+C para encerrar.'
if (-not $NoBrowser) { Start-Process $url }

try {
    while ($true) {
        $client = $listener.AcceptTcpClient()
        try {
            # Evita que uma conexao abandonada bloqueie as proximas visitas.
            if (-not $client.Client.Poll(200000, [Net.Sockets.SelectMode]::SelectRead)) { continue }
            $client.ReceiveTimeout = 3000
            $client.SendTimeout = 10000
            $stream = $client.GetStream()
            $reader = [IO.StreamReader]::new($stream, [Text.Encoding]::ASCII, $false, 1024, $true)
            $request = $reader.ReadLine()
            if (-not $request -or $request -notmatch '^(GET|HEAD) (\S+) HTTP/1\.[01]$') { continue }
            $method = $Matches[1]
            $requestPath = $Matches[2].Split('?')[0]
            while ($reader.ReadLine()) { }
            $relative = [Uri]::UnescapeDataString($requestPath).TrimStart('/').Replace('/', [IO.Path]::DirectorySeparatorChar)
            $file = [IO.Path]::GetFullPath((Join-Path $root $relative))
            if (-not ($file.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase) -or $file -eq $root)) {
                Send-Response $stream 403 'Forbidden' 'text/plain; charset=utf-8' ([Text.Encoding]::UTF8.GetBytes('Acesso negado'))
                continue
            }
            if ([IO.Directory]::Exists($file)) { $file = Join-Path $file 'index.html' }
            if (-not [IO.File]::Exists($file)) {
                Send-Response $stream 404 'Not Found' 'text/plain; charset=utf-8' ([Text.Encoding]::UTF8.GetBytes('Arquivo nao encontrado'))
                continue
            }
            $type = switch ([IO.Path]::GetExtension($file).ToLowerInvariant()) {
                '.html' { 'text/html; charset=utf-8' }
                '.js'   { 'text/javascript; charset=utf-8' }
                '.css'  { 'text/css; charset=utf-8' }
                '.jpg'  { 'image/jpeg' }
                '.jpeg' { 'image/jpeg' }
                '.png'  { 'image/png' }
                '.svg'  { 'image/svg+xml' }
                default { 'application/octet-stream' }
            }
            $length = ([IO.FileInfo]::new($file)).Length
            $header = "HTTP/1.1 200 OK$crlf" +
                "Content-Type: $type$crlf" +
                "Content-Length: $length$crlf" +
                "Connection: close$crlf" +
                "Cache-Control: no-store$crlf$crlf"
            $bytes = [Text.Encoding]::ASCII.GetBytes($header)
            $stream.Write($bytes, 0, $bytes.Length)
            if ($method -eq 'GET') {
                $inputFile = [IO.File]::OpenRead($file)
                try { $inputFile.CopyTo($stream) } finally { $inputFile.Dispose() }
            }
        } catch {
            Write-Warning $_.Exception.Message
        } finally {
            $client.Dispose()
        }
    }
} finally {
    $listener.Stop()
}
