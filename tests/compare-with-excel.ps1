param([Parameter(Mandatory = $true)][string]$Directory)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $Directory).Path
$manifest = Get-Content -LiteralPath (Join-Path $root 'manifest.json') -Raw | ConvertFrom-Json
$excel = $null
$checked = 0
$mismatches = [System.Collections.Generic.List[object]]::new()
try {
    $excel = New-Object -ComObject Excel.Application
    $excel.Visible = $false
    $excel.DisplayAlerts = $false
    $excel.AutomationSecurity = 3
    foreach ($entry in $manifest) {
        $book = $null
        try {
            $path = Join-Path $root $entry.file
            $book = $excel.Workbooks.Open($path, 0, $true)
            $excel.CalculateFullRebuild()
            $sheet = $book.Worksheets.Item([string]$entry.sheet)
            foreach ($cell in $entry.cells) {
                $gross = $sheet.Range([string]$cell.gross).Value2
                $net = $sheet.Range([string]$cell.net).Value2
                if ($null -eq $gross -or $null -eq $net -or
                    [Math]::Abs([double]$gross - [double]$cell.appGross) -gt 0.005 -or
                    [Math]::Abs([double]$net - [double]$cell.appNet) -gt 0.005) {
                    $mismatches.Add(@{ file = $entry.file; grossCell = $cell.gross; netCell = $cell.net;
                        excelGross = $gross; excelNet = $net; appGross = $cell.appGross; appNet = $cell.appNet })
                }
                $checked++
            }
        } finally {
            if ($null -ne $book) { $book.Close($false) }
        }
    }
} finally {
    if ($null -ne $excel) {
        $excel.Quit()
        [void][Runtime.InteropServices.Marshal]::ReleaseComObject($excel)
    }
}
@{ workbooks = @($manifest).Count; workerRows = $checked; mismatches = @($mismatches) } | ConvertTo-Json -Depth 6
if ($mismatches.Count -gt 0) { exit 1 }
