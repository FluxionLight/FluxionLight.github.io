[CmdletBinding()]
param(
    [string]$Repository = (Split-Path -Parent $PSScriptRoot),
    [string]$GitExe = 'git.exe',
    [string]$LogFile = (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'FluxionLight\BlogSync\sync.log')
)

$ErrorActionPreference = 'Stop'
$env:GIT_TERMINAL_PROMPT = '0'
$env:GCM_INTERACTIVE = 'Never'
$commitMessage = 'update blog'

function Write-SyncLog([string]$Message) {
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz') $Message"
    Add-Content -LiteralPath $LogFile -Value $line -Encoding UTF8
    Write-Host $line
}

function Invoke-SyncGit([string[]]$GitArguments) {
    # Windows PowerShell may wrap native stderr as error records even when Git succeeds.
    $ErrorActionPreference = 'Continue'
    $PSNativeCommandUseErrorActionPreference = $false
    $output = & $GitExe -C $Repository -c credential.interactive=never @GitArguments 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw "git $($GitArguments[0]) failed: $($output -join [Environment]::NewLine)"
    }
    $output
}

function Assert-BlogCommits([string]$Range) {
    $otherFiles = Invoke-SyncGit @('log', '--format=%H', '--full-history', $Range, '--', '.', ':(exclude)blog')
    $merges = Invoke-SyncGit @('rev-list', '--merges', $Range)
    $otherSubjects = @(Invoke-SyncGit @('log', '--format=%s', '--no-show-signature', $Range)) -cne $commitMessage
    if ($otherFiles -or $merges -or $otherSubjects) {
        throw 'The local branch contains pending commits outside the blog sync. Review and push them manually.'
    }
}

try {
    $LogFile = [IO.Path]::GetFullPath($LogFile)
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($LogFile))
    $GitExe = Get-Command $GitExe -CommandType Application | Select-Object -First 1 -ExpandProperty Source
    if ((Invoke-SyncGit @('branch', '--show-current')) -cne 'main') {
        throw 'The scheduled sync requires main to be checked out.'
    }
    foreach ($marker in 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-apply', 'rebase-merge', 'sequencer') {
        $markerPath = Invoke-SyncGit @('rev-parse', '--path-format=absolute', '--git-path', $marker)
        if (Test-Path -LiteralPath $markerPath) {
            throw 'A Git operation is in progress. Finish it before syncing the blog.'
        }
    }

    $null = Invoke-SyncGit @('fetch', '--no-tags', 'origin', 'refs/heads/main')
    $remoteHead = Invoke-SyncGit @('rev-parse', 'FETCH_HEAD')
    if ((Invoke-SyncGit @('merge-base', 'HEAD', $remoteHead)) -cne $remoteHead) {
        throw 'Local main is behind or has diverged from origin/main. Reconcile the branches before syncing.'
    }
    Assert-BlogCommits "$remoteHead..HEAD"

    $changes = Invoke-SyncGit @('status', '--porcelain=v1', '--untracked-files=normal', '--', 'blog')
    if ($changes) {
        $null = Invoke-SyncGit @('add', '-A', '--', 'blog')
        if (Invoke-SyncGit @('diff', '--cached', '--name-only', '--', 'blog')) {
            $null = Invoke-SyncGit @('commit', '--only', '-m', $commitMessage, '--', 'blog')
        }
    }

    $localHead = Invoke-SyncGit @('rev-parse', 'refs/heads/main')
    if ($localHead -ceq $remoteHead) {
        Write-SyncLog 'No blog changes to push.'
        exit 0
    }
    Assert-BlogCommits "$remoteHead..$localHead"
    $null = Invoke-SyncGit @('push', 'origin', "${localHead}:refs/heads/main")
    Write-SyncLog "Pushed blog changes to origin/main ($localHead)."
    exit 0
} catch {
    $message = "Blog sync failed: $($_.Exception.Message)"
    try {
        Write-SyncLog $message
    } catch {
        Write-Warning $message
        Write-Warning "Could not write the sync log: $($_.Exception.Message)"
    }
    exit 1
}
