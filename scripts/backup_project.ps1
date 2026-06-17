# backup.ps1 - Automated Project Backup Script

param (
    [string]$Destination = "D:\Backups", # Change 'D:' to your pen drive letter
    [string]$ProjectName = "hiring-platform-backup-$(Get-Date -Format 'yyyy-MM-dd')"
)

$SourcePath = Get-Location
$BackupFolder = Join-Path $Destination $ProjectName
$ZipPath = "$BackupFolder.zip"

Write-Host "--- Starting Backup for Hiring Platform ---" -ForegroundColor Cyan

# 1. Export Docker Data (Optional but recommended)
if (docker ps -q --filter "name=postgres") {
    Write-Host "[1/3] Exporting PostgreSQL database..." -ForegroundColor Yellow
    docker-compose exec -T postgres pg_dumpall -U postgres > "database_backup.sql"
} else {
    Write-Host "[1/3] Skipping DB export (Docker containers not running or no postgres container found)." -ForegroundColor Gray
}

if (docker ps -q --filter "name=resume-service") {
    Write-Host "[2/3] Exporting uploaded files (resumes)..." -ForegroundColor Yellow
    mkdir -p ./backups/uploads
    # Get the actual container name (might have a prefix)
    $containerName = docker ps --filter "name=resume-service" --format "{{.Names}}" | Select-Object -First 1
    docker cp "$($containerName):/app/resume-service/uploads" ./backups/uploads
}

# 2. Compress the project (excluding node_modules and big folders)
Write-Host "[3/3] Compressing project files (skipping node_modules)..." -ForegroundColor Yellow

if (-not (Test-Path $Destination)) {
    mkdir $Destination
}

# Use 7-Zip if available, otherwise use PowerShell's Compress-Archive
# Note: Compress-Archive is slower but always available.
Compress-Archive -Path "$SourcePath\*" -DestinationPath $ZipPath -Force `
    -Filter { $_ -notmatch 'node_modules|.git|.next|dist|backup.zip' }

Write-Host "`nSUCCESS! Backup created at: $ZipPath" -ForegroundColor Green
Write-Host "You can now copy this file to your Pen Drive or Google Drive."
