param([ValidateRange(1, 65535)][int]$Port = 8140)

$root = [IO.Path]::GetFullPath($PSScriptRoot)
$rootPrefix = $root.TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
$types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.png' = 'image/png'; '.json' = 'application/json' }
# Only public assets, never source-control metadata, logs, or local files.
$publicFiles = @('index.html', 'style.css', 'main.js', 'logic.js', 'world.js', 'hud.js', 'tests.html', 'tests.js', 'uitest.html', 'uitest.js', 'shot.html', 'apple-touch-icon.png', 'vendor/three.module.min.js', 'vendor/THREE-LICENSE.txt')
$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host "Dschungel Run 3D: http://localhost:$Port/  (Strg+C beendet)"

try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    $response = $context.Response
    try {
      $response.Headers.Add('Cache-Control', 'no-store')
      $response.Headers.Add('X-Content-Type-Options', 'nosniff')
      if ($context.Request.HttpMethod -notin @('GET', 'HEAD')) {
        $response.StatusCode = 405
        $response.Headers.Add('Allow', 'GET, HEAD')
        continue
      }
      # Validate the raw path before URI normalization can hide traversal.
      $rawPath = ($context.Request.RawUrl -split '\?', 2)[0]
      if (!$rawPath -or !$rawPath.StartsWith('/') -or $rawPath -match '%(?![0-9a-fA-F]{2})') {
        $response.StatusCode = 400
        continue
      }
      $path = [Uri]::UnescapeDataString($rawPath).Substring(1)
      if ($path -eq '') { $path = 'index.html' }
      # Exact allowlist match only; '/' is allowed solely for listed vendor files.
      if ($path -match '[\\:%\x00-\x1f]' -or $path -notin $publicFiles) {
        $response.StatusCode = 404
        continue
      }
      $file = [IO.Path]::GetFullPath([IO.Path]::Combine($root, $path.Replace('/', [IO.Path]::DirectorySeparatorChar)))
      if ($file.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $file -PathType Leaf) -and !((Get-Item -LiteralPath $file).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        $bytes = [IO.File]::ReadAllBytes($file)
        $type = $types[[IO.Path]::GetExtension($file).ToLower()]
        if ($type) { $response.ContentType = $type }
        $response.ContentLength64 = $bytes.Length
        if ($context.Request.HttpMethod -eq 'GET') {
          $response.OutputStream.Write($bytes, 0, $bytes.Length)
        }
      } else {
        $response.StatusCode = 404
      }
    } catch {
      # A malformed request, disappeared file or disconnected client must
      # not take down the server. Do not disclose filesystem details.
      try { $response.StatusCode = 400 } catch { }
    } finally {
      try { $response.Close() } catch { }
    }
  }
} finally {
  $listener.Close()
}
