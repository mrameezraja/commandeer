# Colours and prompt for PowerShell inside Commandeer. Loaded after the user's own
# profile, for this session only. Works in Windows PowerShell 5.1 and PowerShell 7.
# Keep this file ASCII: 5.1 can misread other characters.

$global:Commandeer = @{ Root = (Get-Location).ProviderPath; Colors = @{} }
foreach ($entry in @{
    Clay = '217;119;87'; Coral = '240;150;118'; Sand = '232;196;132'; Sage = '168;196;130'
    Sky = '146;184;220'; Mauve = '208;164;200'; Paper = '240;238;230'; Stone = '150;145;132'; Red = '238;120;108'
  }.GetEnumerator()) {
  $global:Commandeer.Colors[$entry.Key] = "$([char]27)[38;2;$($entry.Value)m"
}
$global:Commandeer.Reset = "$([char]27)[0m"

& {
  $c = $global:Commandeer.Colors
  $syntax = @{
    Command = $c.Coral; Parameter = $c.Sand; String = $c.Sage; Variable = $c.Sky; Number = $c.Mauve
    Keyword = $c.Mauve; Operator = $c.Stone; Member = $c.Sky; Type = $c.Sand; Comment = $c.Stone
    Default = $c.Paper; ContinuationPrompt = $c.Stone; Error = $c.Red; Emphasis = $c.Clay
    InlinePrediction = $c.Stone; ListPrediction = $c.Sand
  }
  # One at a time: older PSReadLine versions reject names they don't know.
  foreach ($name in $syntax.Keys) {
    try { Set-PSReadLineOption -Colors @{ $name = $syntax[$name] } -ErrorAction Stop } catch { }
  }

  if ($PSStyle.FileInfo) {
    $PSStyle.FileInfo.Directory = $c.Sky
    $PSStyle.FileInfo.Executable = $c.Sage
    $PSStyle.Formatting.TableHeader = $c.Clay
    $PSStyle.Formatting.CustomTableHeaderLabel = $c.Clay
    $PSStyle.Formatting.FormatAccent = $c.Clay
    $PSStyle.Formatting.Error = $c.Red
    $PSStyle.Formatting.ErrorAccent = $c.Sand
    $PSStyle.Formatting.Warning = $c.Sand
  }
}

# Reads the branch from .git directly, which is much faster than running git.
function global:Get-CommandeerBranch {
  try {
    $dir = (Get-Location -PSProvider FileSystem).ProviderPath
    while ($dir) {
      $git = [IO.Path]::Combine($dir, '.git')
      if ([IO.File]::Exists($git)) {
        # Worktrees and submodules: .git is a file that points to the real folder.
        $target = [IO.File]::ReadAllText($git).Trim() -replace '^gitdir:\s*', ''
        $git = [IO.Path]::GetFullPath([IO.Path]::Combine($dir, $target))
      }
      $headFile = [IO.Path]::Combine($git, 'HEAD')
      if ([IO.File]::Exists($headFile)) {
        $head = [IO.File]::ReadAllText($headFile).Trim()
        if ($head -match '^ref: refs/heads/(.+)$') { return $Matches[1] }
        return $head.Substring(0, 7)
      }
      $dir = [IO.Path]::GetDirectoryName($dir)
    }
  } catch { }
}

# Replace only PowerShell's standard prompt, never one the user has set up.
if ("$function:prompt" -match '\$\(\$executionContext\.SessionState\.Path\.CurrentLocation\)') {
  function global:prompt {
    $ok = $?
    $c = $global:Commandeer.Colors
    $root = $global:Commandeer.Root
    $here = (Get-Location).ProviderPath
    if ($here -eq $root -or $here.StartsWith($root.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {
      $here = [IO.Path]::GetFileName($root.TrimEnd('\')) + $here.Substring($root.Length)
    }
    $branch = Get-CommandeerBranch
    $info = "$($c.Sand)$here"
    if ($branch) { $info += " $($c.Stone)($($c.Sage)$branch$($c.Stone))" }
    $mark = if ($ok) { $c.Clay } else { $c.Red }
    "`n$info`n$mark$([char]0x276F)$($global:Commandeer.Reset) "
  }
}
