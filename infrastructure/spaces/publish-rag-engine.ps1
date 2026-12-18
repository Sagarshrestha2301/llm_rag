# Publishes the RAG engine to a Hugging Face Docker Space.
#
# Usage:
#   $env:HF_TOKEN = "hf_..."                                  # write token
#   ./infrastructure/spaces/publish-rag-engine.ps1 -Owner <hf-username> -Space ragar-engine
#
# What it does:
#   1. Stages a self-contained Space repo (Dockerfile, README, requirements, app/)
#      from the monorepo into .hf-space/rag-engine (gitignored).
#   2. Commits and force-pushes the staged tree to https://huggingface.co/spaces/<Owner>/<Space>.
#      The push overwrites the Space repo's contents on purpose: the monorepo is the source of truth.
#
# The Space itself must already exist (created as a Docker Space) and the secrets listed in
# infrastructure/spaces/rag-engine.README.md must be set once in the Space settings.
param(
    [Parameter(Mandatory = $true)][string]$Owner,
    [Parameter(Mandatory = $true)][string]$Space
)

$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path "$PSScriptRoot/../..").Path
$stage = Join-Path $repoRoot ".hf-space/$Space"

if (-not $env:HF_TOKEN) {
    throw "HF_TOKEN is not set. Create a write token at https://huggingface.co/settings/tokens."
}

$engine = Join-Path $repoRoot "services/rag-engine"
$spaces = Join-Path $repoRoot "infrastructure/spaces"

# --- 1. Stage the Space repo ------------------------------------------------
if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
New-Item -ItemType Directory -Path $stage | Out-Null

Copy-Item "$engine/app"                                   "$stage/app" -Recurse
# __pycache__/pytest caches must never ship to the Space build context.
Get-ChildItem $stage -Recurse -Directory -Filter "__pycache__" | Remove-Item -Recurse -Force
Get-ChildItem $stage -Recurse -Directory -Filter ".pytest_cache" | Remove-Item -Recurse -Force
Copy-Item "$engine/requirements.txt"                      "$stage/requirements.txt"
Copy-Item "$engine/pyproject.toml"                        "$stage/pyproject.toml"
Copy-Item "$spaces/rag-engine.Dockerfile"                 "$stage/Dockerfile"
Copy-Item "$spaces/rag-engine.README.md"                  "$stage/README.md"

Write-Host "Staged Space contents in $stage"

# --- 2. Commit and push ------------------------------------------------------
$remote = "https://$($env:HF_TOKEN):@huggingface.co/spaces/$Owner/$Space"

Push-Location $stage
try {
    git init --initial-branch=main | Out-Null
    git remote remove origin 2>$null
    git remote add origin $remote
    git add .
    git -c user.name="publish-rag-engine" -c user.email="publish@local" commit -m "Publish RAGar engine from monorepo" | Out-Null
    git push --force origin main
}
finally {
    Pop-Location
}

Write-Host "Pushed. Build status: https://huggingface.co/spaces/$Owner/$Space"
Write-Host "Engine URL (set as RAG_SERVICE_URL in the API): https://$Owner-$Space.hf.space"
