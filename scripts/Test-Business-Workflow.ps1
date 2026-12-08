$ErrorActionPreference='Stop'
if(!(Get-Content $env:BSS_TEST_SETTINGS -Raw).Contains('Database=BssArchitectureTests_')){throw 'Dedicated test database required'}
$base=$env:BSS_API_URL+'/api/v1/'
function Post($route,$body,$headers){Invoke-RestMethod ($base+$route) -Method Post -ContentType application/json -Body ($body|ConvertTo-Json -Depth 8) -Headers $headers}
function Login($name){$r=Post 'auth/login' @{username=$name;password='123456'} @{};@{Authorization='Bearer '+$r.token}}
function Check($ok,$name){if(!$ok){throw ('FAIL '+$name)};Write-Output ('PASS '+$name)}
function Denied($route,$body,$headers,$name){try{Post $route $body $headers|Out-Null}catch{if([int]$_.Exception.Response.StatusCode-in@(400,401,403,409)){Check $true $name;return};throw};throw ('FAIL '+$name)}
$a=Login admin;$d=Login driver01;$t=Login tech01
$before=(Invoke-RestMethod ($base+'wallet') -Headers $d).SoDuVi
$key=[guid]::NewGuid().ToString()
$p=Post 'wallet/topup' @{amount=321;requestId=$key} $d
Check ($p.status-eq'Pending') 'Legacy topup must stay Pending'
Check ((Invoke-RestMethod ($base+'wallet') -Headers $d).SoDuVi-eq$before) 'No credit before settlement'
Denied "payments/$key/result" @{result='Succeeded'} $d 'Customer cannot settle'
Denied "payments/$key/result" @{result='Succeeded'} $t 'Technician cannot settle'
Post "payments/$key/result" @{result='Succeeded'} $a|Out-Null
Post "payments/$key/result" @{result='Succeeded'} $a|Out-Null
Check ((Invoke-RestMethod ($base+'wallet') -Headers $d).SoDuVi-eq($before+321)) 'Admin credits once'
Denied "payments/$key/result" @{result='Failed'} $a 'Final result immutable'
$s=[guid]::NewGuid().ToString('N').Substring(0,10)
$c=Post 'customers/create' @{username='flow_'+$s;password='123456';name='Workflow test';phone='09'+[datetime]::UtcNow.Ticks.ToString().Substring(6,10);licensePlate='TEST-'+$s;requestId=[guid]::NewGuid().ToString()} $a
$id=$c.customerId;$ch=Login ('flow_'+$s)
$r=@{method='QR';action='Issue';requestId=[guid]::NewGuid().ToString()}
$q=Post "customers/$id/identifiers" $r $a
Check ((Post "customers/$id/identifiers" $r $a).code-eq$q.code) 'Issue idempotent'
Denied "customers/$id/identifiers" $r $t 'Technician cannot issue'
Check ((Post 'auth/kiosk-scan' @{method='QR';code=$q.code} $ch).customerId-eq$id) 'QR recognizes authenticated owner'
Denied 'auth/kiosk-scan' @{method='QR';code=$q.code} @{} 'QR alone cannot issue token'
Denied 'auth/kiosk-scan' @{method='QR';code=$q.code} $d 'QR cannot change account'
$rot=Post "customers/$id/identifiers" @{method='QR';action='Rotate';requestId=[guid]::NewGuid().ToString()} $a
Denied 'auth/kiosk-scan' @{method='QR';code=$q.code} $ch 'Old code invalid after rotate'
Post "customers/$id/identifiers" @{method='QR';action='Revoke';requestId=[guid]::NewGuid().ToString()} $a|Out-Null
Denied 'auth/kiosk-scan' @{method='QR';code=$rot.code} $ch 'Revoked code invalid'
$rfid=Post "customers/$id/identifiers" @{method='RFID';action='Issue';requestId=[guid]::NewGuid().ToString()} $a
Check ((Post 'auth/kiosk-scan' @{method='RFID';code=$rfid.code} $ch).customerId-eq$id) 'RFID recognizes owner'
$history=Invoke-RestMethod ($base+"customers/$id/identifiers/history") -Headers $a
Check ($history.Count-eq4) 'Identifier audit records every lifecycle change'
$ticket=Post 'auth/browser-ticket' @{} $ch
$browser=Post 'auth/browser-exchange' @{ticket=$ticket.ticket} @{}
Check ($browser.user.customerId-eq$id) 'Browser keeps exact signed-in owner'
Denied 'auth/browser-exchange' @{ticket=$ticket.ticket} @{} 'Ticket cannot replay'
$ticket=Post 'auth/browser-ticket' @{} $ch
Post 'auth/logout' @{} $ch|Out-Null
Denied 'auth/browser-exchange' @{ticket=$ticket.ticket} @{} 'Logout revokes ticket'
'WORKFLOW REGRESSION PASSED'
