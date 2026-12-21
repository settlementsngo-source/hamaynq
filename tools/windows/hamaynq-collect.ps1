# hamaynq.am - daily collection of yeghegnadzor.am pages on this computer.
#
# yeghegnadzor.am refuses requests from GitHub's servers, but opens normally from a computer in
# Armenia. Once a day Windows runs this script (task "hamaynq-daily"): it reads the public pages
# that scripts/update_data.py needs, puts them in one JSON file and saves it to GitHub as
# cache/yeghegnadzor.json. That push starts the "Update data" workflow, which updates the site.
#
# It does exactly what tools/collect.js does in a browser: 15-40 requests, one at a time.
# Works in Windows PowerShell 5.1 (built into Windows 10 and 11). Nothing else to install.
# Armenian words are written as \u codes so the file reads the same in any encoding.
# PowerShell variable names ignore case (site and SITE would be one variable), so names here never differ by case alone.
#
# Files next to this script: token.dat (the GitHub token, encrypted by Windows for this user),
# log.txt (what each run did), last.txt (time of the last successful run).

param([switch]$Force)

$ErrorActionPreference = 'Stop'
# TLS 1.2 for GitHub on older Windows; newer Windows already chooses the best version itself
try {
    $sp = [Net.ServicePointManager]::SecurityProtocol
    if ($sp -ne [Net.SecurityProtocolType]::SystemDefault) { [Net.ServicePointManager]::SecurityProtocol = $sp -bor [Net.SecurityProtocolType]::Tls12 }
} catch { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 }
Add-Type -AssemblyName System.Net.Http

$Dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$LogFile = Join-Path $Dir 'log.txt'
$LastFile = Join-Path $Dir 'last.txt'
$TokenFile = Join-Path $Dir 'token.dat'

$SITE = 'https://www.yeghegnadzor.am'
$DOC = '/Pages/DocFlow/Default.aspx'
$START = '2026-11-11'      # the merged council's first session
$RAW = 'https://raw.githubusercontent.com/settlementsngo-source/hamaynq/main/data/site.json'
$API = 'https://api.github.com/repos/settlementsngo-source/hamaynq/contents/cache/yeghegnadzor.json'
$UA = 'bnakavayrer-monitor/1.0 (+https://hamaynq.am)'

function U([string]$s) { [regex]::Unescape($s) }
$W_DECISION_SPACED = U '\u0548 \u0550 \u0548 \u0547 \u0548\u0552 \u0544'
$W_DECISION = U '\u0548\u0550\u0548\u0547\u0548\u0552\u0544'
$W_HEAD_SIGN = U '\u0540\u0531\u0544\u0531\u0545\u0546\u0554\u053B \u0542\u0535\u053F\u0531\u054E\u0531\u0550\u055D'
$W_ATTACHED = U '\u053F\u056B\u0581 \u0583\u0561\u057D\u057F\u0561\u0569\u0572\u0569\u0565\u0580'
$RX_SESSION_OR_AUCTION = '\u0546\u053B\u054D\u054F|\u0531\u0543\u0548\u0552\u0550\u0534'
$W_COMMIT = U '\u0540\u0561\u057E\u0561\u0584\u0578\u0582\u0574\u055D '

function Write-Log([string]$m) {
    $line = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '  ' + $m
    Write-Host $line
    $old = @()
    if (Test-Path $LogFile) { $old = @(Get-Content -Path $LogFile -Encoding UTF8 | Select-Object -Last 400) }
    Set-Content -Path $LogFile -Value ($old + $line) -Encoding UTF8
}

# ---------- web ----------
$handler = New-Object System.Net.Http.HttpClientHandler
$handler.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate
$http = New-Object System.Net.Http.HttpClient($handler)
$http.Timeout = [TimeSpan]::FromSeconds(90)
[void]$http.DefaultRequestHeaders.TryAddWithoutValidation('User-Agent', $UA)

function Read-Body($response) {
    $bytes = $response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
    $enc = [System.Text.Encoding]::UTF8
    $ct = $response.Content.Headers.ContentType
    if ($ct -and $ct.CharSet) {
        try { $enc = [System.Text.Encoding]::GetEncoding($ct.CharSet.Trim('"')) } catch { }
    }
    return $enc.GetString($bytes)
}

# one public page; a path starting with / is on yeghegnadzor.am
function Get-Page([string]$path) {
    Start-Sleep -Milliseconds 250
    $url = $path
    if ($path.StartsWith('/')) { $url = $SITE + $path }
    $r = $http.GetAsync($url).GetAwaiter().GetResult()
    if (-not $r.IsSuccessStatusCode) { throw ('{0} {1}' -f [int]$r.StatusCode, $url) }
    return (Read-Body $r)
}

# ---------- the same helpers as collect.js ----------
function Get-Rows([string]$h) {
    $ms = [regex]::Matches($h, '<tr class="dfGrid[\s\S]*?</tr>')
    $out = New-Object System.Collections.Generic.List[string]
    foreach ($m in $ms) { $out.Add($m.Value) }
    return ($out -join "`n")
}

function ConvertTo-PlainText([string]$h) {
    $h = [regex]::Replace($h, '<(script|style)[^>]*>[\s\S]*?</\1>', ' ', 'IgnoreCase')
    $h = [regex]::Replace($h, '<[^>]+>', ' ')
    $h = [System.Net.WebUtility]::HtmlDecode($h)
    return ([regex]::Replace($h, '\s+', ' ')).Trim()
}

function ConvertTo-Iso([string]$d) {   # 21/12/2026 -> 2026-12-21
    $p = $d.Split('/')
    [array]::Reverse($p)
    return ($p -join '-')
}

function Test-Before([string]$isoDate) { return ([string]::CompareOrdinal($isoDate, $START) -lt 0) }

function Get-Slice([string]$s, [int]$from, [int]$to) {   # like JavaScript's s.slice(from, to)
    if ($from -lt 0) { $from = 0 }
    if ($to -gt $s.Length) { $to = $s.Length }
    if ($to -le $from) { return '' }
    return $s.Substring($from, $to - $from)
}

function ConvertTo-JsonString([string]$s) { return (ConvertTo-Json -InputObject $s -Compress) }

# ---------- GitHub ----------
function Get-Token {
    if (-not (Test-Path $TokenFile)) { throw 'No token.dat: run the setup again.' }
    $sec = (Get-Content -Path $TokenFile -Raw).Trim() | ConvertTo-SecureString
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

function Invoke-GitHub([string]$method, [string]$url, [string]$body, [string]$token) {
    $req = New-Object System.Net.Http.HttpRequestMessage((New-Object System.Net.Http.HttpMethod($method)), $url)
    [void]$req.Headers.TryAddWithoutValidation('Authorization', 'Bearer ' + $token)
    [void]$req.Headers.TryAddWithoutValidation('Accept', 'application/vnd.github+json')
    [void]$req.Headers.TryAddWithoutValidation('X-GitHub-Api-Version', '2022-11-28')
    if ($body) { $req.Content = New-Object System.Net.Http.StringContent($body, [System.Text.Encoding]::UTF8, 'application/json') }
    $r = $http.SendAsync($req).GetAwaiter().GetResult()
    return @{ status = [int]$r.StatusCode; text = (Read-Body $r) }
}

function Save-ToGitHub([string]$text, [string]$token) {
    $b64 = [Convert]::ToBase64String((New-Object System.Text.UTF8Encoding($false)).GetBytes($text))
    $message = $W_COMMIT + (Get-Date -Format 'yyyy-MM-dd') + ' (yeghegnadzor.am)'
    for ($try = 1; $try -le 2; $try++) {
        $cur = Invoke-GitHub 'GET' ($API + '?ref=main') $null $token
        if ($cur.status -eq 401) { throw 'GitHub: the token is not valid or has expired (401). Run the setup again with a new token.' }
        $sha = $null
        if ($cur.status -eq 200) {
            $sm = [regex]::Match($cur.text, '"sha"\s*:\s*"([0-9a-f]{40})"')
            if ($sm.Success) { $sha = $sm.Groups[1].Value }
        }
        elseif ($cur.status -ne 404) { throw ('GitHub GET ' + $cur.status + ': ' + (Get-Slice $cur.text 0 300)) }
        $body = '{"message":' + (ConvertTo-JsonString $message) + ',"content":"' + $b64 + '","branch":"main"'
        if ($sha) { $body += ',"sha":"' + $sha + '"' }
        $body += '}'
        $put = Invoke-GitHub 'PUT' $API $body $token
        if ($put.status -eq 200 -or $put.status -eq 201) { return }
        if (($put.status -eq 409 -or $put.status -eq 422) -and $try -eq 1) { Start-Sleep -Seconds 5; continue }
        if ($put.status -eq 403 -or $put.status -eq 404) { throw ('GitHub PUT ' + $put.status + ': the token cannot write to settlementsngo-source/hamaynq. Create it with "Contents: Read and write" for that repository.') }
        throw ('GitHub PUT ' + $put.status + ': ' + (Get-Slice $put.text 0 300))
    }
}

# ---------- collection (the same steps as tools/collect.js) ----------
function Invoke-Collect {
    $pages = New-Object 'System.Collections.Generic.Dictionary[string,string]'
    $notes = New-Object System.Collections.Generic.List[string]

    # what the site already has, so that only new decisions' pages are opened
    # (without it every decision page since the start would be opened, so the run stops instead)
    $knownCouncil = New-Object 'System.Collections.Generic.HashSet[string]'
    $knownHead = New-Object 'System.Collections.Generic.HashSet[string]'
    $knownAnn = New-Object 'System.Collections.Generic.HashSet[string]'
    try {
        $siteData = (Get-Page ($RAW + '?t=' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())) | ConvertFrom-Json
    } catch { throw ('site.json not read: ' + $_.Exception.Message) }
    foreach ($d in @($siteData.decisions)) { if ($null -ne $d.no) { [void]$knownCouncil.Add([string]$d.no) } }
    foreach ($d in @($siteData.head)) { if ($null -ne $d.no) { [void]$knownHead.Add([string]$d.no) } }
    foreach ($a in @($siteData.announcements)) { if ($null -ne $a.id) { [void]$knownAnn.Add([string]$a.id) } }

    # council decisions: list pages, newest first, until a page holds nothing new
    $ROW = '<tr class="dfGrid[^"]*">\s*<td[^>]*><a[^>]*href="\?a=v&(?:amp;)?g=[0-9a-f-]{36}"[^>]*>([^<]+)</a>\s*</td><td[^>]*>([0-9]{2}/[0-9]{2}/[0-9]{4})</td>'
    $newCouncil = 0
    for ($p = 1; $p -le 6; $p++) {
        $q = '?nt=1&dt=CouncilorDecision'
        if ($p -gt 1) { $q += '&Grd=Page$' + $p }
        $rows = Get-Rows (Get-Page ($DOC + $q))
        if (-not $rows) { break }
        $pages[$SITE + $DOC + $q] = $rows
        $fresh = 0; $older = $false
        foreach ($m in [regex]::Matches($rows, $ROW)) {
            if (Test-Before (ConvertTo-Iso $m.Groups[2].Value)) { $older = $true; continue }
            if (-not $knownCouncil.Contains($m.Groups[1].Value.Trim())) { $fresh++ }
        }
        $newCouncil += $fresh
        if ($older -or ($p -ge 2 -and $fresh -eq 0)) { break }
    }

    # sessions
    $pages[$SITE + $DOC + '?nt=1&dt=Council'] = Get-Rows (Get-Page ($DOC + '?nt=1&dt=Council'))

    # the head's decisions: list pages, and the page of each decision the site does not have yet
    $HEAD_ROW = '<tr class="dfGrid[^"]*">\s*<td[^>]*>([^<]+)</td>\s*<td[^>]*>([0-9]{2}/[0-9]{2}/[0-9]{4})</td>\s*<td><a[^>]*href="\?a=v&(?:amp;)?g=([0-9a-f-]{36})"'
    $dash = New-Object System.Text.RegularExpressions.Regex('--')
    $newHead = 0
    for ($p = 1; $p -le 10; $p++) {
        $q = '?nt=1&dt=Voroshum'
        if ($p -gt 1) { $q += '&Grd=Page$' + $p }
        $rows = Get-Rows (Get-Page ($DOC + $q))
        if (-not $rows) { break }
        $pages[$SITE + $DOC + $q] = $rows
        $older = $false
        $before = $newHead
        foreach ($m in [regex]::Matches($rows, $HEAD_ROW)) {
            $no = $dash.Replace($m.Groups[1].Value, '-', 1).Trim()
            if (Test-Before (ConvertTo-Iso $m.Groups[2].Value)) { $older = $true; continue }
            if ($knownHead.Contains($no)) { continue }
            $g = $m.Groups[3].Value
            $t = ConvertTo-PlainText (Get-Page ($DOC + '?a=v&g=' + $g))
            $a = $t.IndexOf($W_DECISION_SPACED, [StringComparison]::Ordinal)
            if ($a -lt 0) { $a = [Math]::Max($t.IndexOf($W_DECISION, [StringComparison]::Ordinal), 0) }
            $b = $t.IndexOf($W_HEAD_SIGN, $a, [StringComparison]::Ordinal)
            if ($b -lt 0) { $b = $t.IndexOf($W_ATTACHED, $a, [StringComparison]::Ordinal) }
            $end = $a + 4200
            if ($b -gt $a) { $end = $b + 40 }
            $pages[$SITE + $DOC + '?a=v&g=' + $g] = Get-Slice $t ($a - 20) $end
            $newHead++
        }
        if ($older -or ($p -ge 2 -and $newHead -eq $before)) { break }
    }

    # announcements: the list, and the text of new session and auction notices
    $ANN_LIST = '/Pages/Misc/Announces/List.aspx'
    $annPage = [regex]::Replace((Get-Page $ANN_LIST), '<(script|style)[^>]*>[\s\S]*?</\1>', ' ', 'IgnoreCase')
    $parts = $annPage -csplit 'class="HplFAQList"', 0, 'SimpleMatch'
    $chunks = New-Object System.Collections.Generic.List[string]
    for ($i = 1; $i -lt [Math]::Min($parts.Length, 16); $i++) {
        $c = [regex]::Replace($parts[$i], '<img[^>]*>', ' ', 'IgnoreCase')
        $c = [regex]::Replace($c, '\sstyle="[^"]*"', ' ', 'IgnoreCase')
        $chunks.Add((Get-Slice $c 0 6000))
    }
    $pages[$SITE + $ANN_LIST] = (($chunks | ForEach-Object { '<div class="HplFAQList"' + $_ }) -join "`n")
    $k = 0
    foreach ($chunk in $chunks) {
        if ($k -ge 8) { break }
        $k++
        $m = [regex]::Match($chunk, 'recID=([0-9]+)"[^>]*>([\s\S]*?)</a>')
        if (-not $m.Success -or $knownAnn.Contains($m.Groups[1].Value)) { continue }
        $title = (ConvertTo-PlainText $m.Groups[2].Value).ToUpperInvariant()
        if (-not [regex]::IsMatch($title, $RX_SESSION_OR_AUCTION, 'IgnoreCase')) { continue }
        $view = '/Pages/Misc/Announces/view.aspx?recID=' + $m.Groups[1].Value
        $pages[$SITE + $view] = ConvertTo-PlainText (Get-Page $view)
    }

    # residents' problem register: the list as it is, and each report's details
    $probs = Get-Page ($DOC + '?nt=1&dt=R_Problems')
    $pages[$SITE + $DOC + '?nt=1&dt=R_Problems'] = $probs
    $guids = New-Object System.Collections.Generic.List[string]
    foreach ($m in [regex]::Matches($probs, 'href="Default\.aspx\?a=v&(?:amp;)?g=([0-9a-f-]{36})"')) {
        if (-not $guids.Contains($m.Groups[1].Value)) { $guids.Add($m.Groups[1].Value) }
    }
    $n = 0
    foreach ($g in $guids) {
        if ($n -ge 30) { break }
        $n++
        $h = Get-Page ($DOC + '?a=v&g=' + $g)
        $i = $h.IndexOf('<h3', [StringComparison]::Ordinal)
        $j = $h.LastIndexOf('</h3>', [StringComparison]::Ordinal)
        $v = ''
        if ($i -ge 0) { $v = Get-Slice $h $i ($j + 600) }
        $pages[$SITE + $DOC + '?a=v&g=' + $g] = $v
    }

    # one page per line, so the file stays readable on GitHub
    $keys = New-Object 'string[]' $pages.Count
    $pages.Keys.CopyTo($keys, 0)
    [Array]::Sort($keys, [StringComparer]::Ordinal)
    $sb = New-Object System.Text.StringBuilder
    $collected = [DateTime]::UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", [Globalization.CultureInfo]::InvariantCulture)
    [void]$sb.Append("{`n`"version`": 1,`n`"collected`": `"" + $collected + "`",`n`"pages`": {`n")
    for ($i = 0; $i -lt $keys.Length; $i++) {
        if ($i -gt 0) { [void]$sb.Append(",`n") }
        [void]$sb.Append((ConvertTo-JsonString $keys[$i]) + ': ' + (ConvertTo-JsonString $pages[$keys[$i]]))
    }
    [void]$sb.Append("`n}`n}`n")
    return @{
        text = $sb.ToString(); pages = $keys.Length; newCouncil = $newCouncil; newHead = $newHead
        problems = $guids.Count; notes = ($notes -join '; ')
    }
}

# ---------- run ----------
try {
    if (-not $Force -and (Test-Path $LastFile)) {
        $last = [DateTime]::Parse((Get-Content -Path $LastFile -Raw).Trim(), [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind)
        if (([DateTime]::UtcNow - $last).TotalHours -lt 6) { Write-Log 'Skipped: collected less than 6 hours ago.'; exit 0 }
    }
    $token = Get-Token
    Write-Log 'Collecting yeghegnadzor.am ...'
    $res = Invoke-Collect
    $kb = [Math]::Round([System.Text.Encoding]::UTF8.GetByteCount($res.text) / 1024)
    if ($res.pages -lt 5) { throw ('Only ' + $res.pages + ' pages collected; nothing saved.') }
    Save-ToGitHub $res.text $token
    Set-Content -Path $LastFile -Value ([DateTime]::UtcNow.ToString('o')) -Encoding ASCII
    $msg = 'OK: ' + $res.pages + ' pages, ' + $kb + ' KB, new council decisions ' + $res.newCouncil + ', new head decisions ' + $res.newHead + ', problems ' + $res.problems + '. Saved to GitHub.'
    if ($res.notes) { $msg += ' Notes: ' + $res.notes }
    Write-Log $msg
    exit 0
} catch {
    Write-Log ('ERROR: ' + $_.Exception.Message)
    exit 1
}
