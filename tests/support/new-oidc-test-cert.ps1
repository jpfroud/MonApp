param(
  [Parameter(Mandatory = $true)]
  [string]$Directory
)

$ErrorActionPreference = 'Stop'
$target = [IO.Path]::GetFullPath($Directory)
if ([IO.Directory]::Exists($target)) {
  throw 'Use a new directory for the short-lived OIDC fixture certificates.'
}
[IO.Directory]::CreateDirectory($target) | Out-Null

$caKey = [Security.Cryptography.RSA]::Create(2048)
$serverKey = [Security.Cryptography.RSA]::Create(2048)
$ca = $null
$server = $null
try {
  $sha256 = [Security.Cryptography.HashAlgorithmName]::SHA256
  $padding = [Security.Cryptography.RSASignaturePadding]::Pkcs1
  $now = [DateTimeOffset]::FromUnixTimeSeconds([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())
  $caRequest = [Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=Canevif Loopback Test CA', $caKey, $sha256, $padding)
  $caRequest.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($true, $true, 0, $true))
  $caUsage = [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyCertSign
  $caRequest.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new($caUsage, $true))
  $ca = $caRequest.CreateSelfSigned($now.AddMinutes(-5), $now.AddDays(1))

  $serverRequest = [Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=localhost', $serverKey, $sha256, $padding)
  $serverRequest.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false, $false, 0, $true))
  $serverUsage = [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature -bor
    [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyEncipherment
  $serverRequest.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new($serverUsage, $true))
  $serverPurposes = [Security.Cryptography.OidCollection]::new()
  $serverPurposes.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1')) | Out-Null
  $serverRequest.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($serverPurposes, $false))
  $names = [Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
  $names.AddDnsName('localhost')
  $names.AddIpAddress([Net.IPAddress]::Loopback)
  $names.AddIpAddress([Net.IPAddress]::IPv6Loopback)
  $serverRequest.CertificateExtensions.Add($names.Build())
  $serial = [Security.Cryptography.RandomNumberGenerator]::GetBytes(16)
  $server = $serverRequest.Create($ca, $now.AddMinutes(-4), $now.AddHours(4), $serial)

  $caPath = Join-Path $target 'ca.pem'
  $certPath = Join-Path $target 'server.pem'
  $keyPath = Join-Path $target 'server.key'
  [IO.File]::WriteAllText($caPath, $ca.ExportCertificatePem())
  [IO.File]::WriteAllText($certPath, $server.ExportCertificatePem())
  [IO.File]::WriteAllText($keyPath, $serverKey.ExportPkcs8PrivateKeyPem())
  $spki = [Security.Cryptography.SHA256]::HashData($serverKey.ExportSubjectPublicKeyInfo())
  @{
    ca = $caPath
    cert = $certPath
    key = $keyPath
    spkiSha256 = [Convert]::ToBase64String($spki)
  } | ConvertTo-Json -Compress
} finally {
  if ($null -ne $server) { $server.Dispose() }
  if ($null -ne $ca) { $ca.Dispose() }
  $serverKey.Dispose()
  $caKey.Dispose()
}
