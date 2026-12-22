# CASCADEIQ AI — One-Command Local Launcher
Write-Host "Starting CASCADEIQ AI Unified Platform (http://127.0.0.1:8010)..." -ForegroundColor Cyan
Write-Host "  Web App:  http://127.0.0.1:8010/" -ForegroundColor Green
Write-Host "  API Docs: http://127.0.0.1:8010/api/docs" -ForegroundColor Green
Write-Host ""
Write-Host "Demo Admin: admin@cascadeiq.ai / CascadeAdmin!2026" -ForegroundColor Gray
Write-Host "Demo SRE:   sre@cascadeiq.ai   / CascadeSRE!2026" -ForegroundColor Gray
Write-Host "Demo ML:    ml@cascadeiq.ai    / CascadeML!2026" -ForegroundColor Gray
Write-Host ""

Set-Location $PSScriptRoot
python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8010
