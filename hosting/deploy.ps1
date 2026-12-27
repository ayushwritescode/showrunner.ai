# Puts the dashboard on its own address in your AWS account, and every newer version after it.
# powershell -ExecutionPolicy Bypass -File hosting\deploy.ps1 -Address board.example.com -HostedZoneId Z123 -Store project.supabase.co
# It shows the account first and makes nothing before you type yes. It stops when the recipe would do anything unexpected.
param(
  [Parameter(Mandatory = $true)][string]$Address,
  [Parameter(Mandatory = $true)][string]$HostedZoneId,
  [Parameter(Mandatory = $true)][string]$Store,
  [string]$Stack = "showrunner",
  [string]$Profile,
  [switch]$Yes
)
$ErrorActionPreference = "Stop"; $env:AWS_PAGER = ""
if ($Profile) { $env:AWS_PROFILE = $Profile }
Set-Location (Join-Path $PSScriptRoot "..")
# CloudFront takes certificates from us-east-1 only, so everything is made there.
function Invoke-Aws { $out = & aws @args --region us-east-1 --output json; if ($LASTEXITCODE) { throw "AWS refused: aws $($args[0]) $($args[1])" }; if ($out) { ($out -join "`n") | ConvertFrom-Json } }
function Stop-Here($why) { Write-Host "Stopped: $why" -ForegroundColor Red; exit 1 }

if (git status --porcelain) { Stop-Here "the folder has changes that are not committed, so nobody could tell what is online" }
$me = Invoke-Aws sts get-caller-identity
Write-Host "Account $($me.Account), as $($me.Arn)"

$found = @((Invoke-Aws cloudformation list-stacks).StackSummaries | Where-Object { $_.StackName -eq $Stack -and $_.StackStatus -ne "DELETE_COMPLETE" })
$state = if ($found) { $found[0].StackStatus } else { "none" }
$new = $state -in "none", "REVIEW_IN_PROGRESS"
if (-not $new -and $state -notin "CREATE_COMPLETE", "UPDATE_COMPLETE", "UPDATE_ROLLBACK_COMPLETE") { Stop-Here "the stack $Stack is in the state $state. Look at it in the AWS console, CloudFormation, us-east-1" }

$type = if ($new) { "CREATE" } else { "UPDATE" }
$name = "deploy-" + (Get-Date -Format "yyyyMMddHHmmss")
$null = Invoke-Aws cloudformation create-change-set --stack-name $Stack --change-set-name $name --change-set-type $type --template-body "file://hosting/aws.yaml" --parameters "ParameterKey=Address,ParameterValue=$Address" "ParameterKey=HostedZoneId,ParameterValue=$HostedZoneId" "ParameterKey=Store,ParameterValue=$Store"
do { Start-Sleep -Seconds 3; $set = Invoke-Aws cloudformation describe-change-set --stack-name $Stack --change-set-name $name } while ($set.Status -like "*PENDING" -or $set.Status -like "*IN_PROGRESS")

if ($set.Status -eq "FAILED" -and -not $new -and $set.StatusReason -match "didn't contain changes|No updates") { $null = Invoke-Aws cloudformation delete-change-set --stack-name $Stack --change-set-name $name; Write-Host "The AWS side is up to date" }
elseif ($set.Status -ne "CREATE_COMPLETE") { Stop-Here "AWS could not read the recipe: $($set.StatusReason)" }
else {
  $does = @($set.Changes | ForEach-Object { $_.ResourceChange })
  $does | ForEach-Object { Write-Host ("  {0,-7} {1}" -f $_.Action, $_.ResourceType) }
  $wanted = "AWS::CertificateManager::Certificate", "AWS::CloudFront::Distribution", "AWS::CloudFront::OriginAccessControl", "AWS::CloudFront::ResponseHeadersPolicy", "AWS::Route53::RecordSet", "AWS::S3::Bucket", "AWS::S3::BucketPolicy"
  $odd = if ($new) { @($does | Where-Object { $_.Action -ne "Add" }).Count -or (($does.ResourceType | Sort-Object) -join ",") -ne (($wanted | Sort-Object) -join ",") } else { @($does | Where-Object { $_.Action -ne "Modify" -or $_.Replacement -ne "False" }).Count }
  if ($odd) { Stop-Here "that is not what was expected. Nothing was made. The change set $name can be read in the AWS console" }
  if (-not $Yes -and (Read-Host "Make this in account $($me.Account)? Type yes") -ne "yes") { Stop-Here "nothing was made" }
  $null = Invoke-Aws cloudformation execute-change-set --stack-name $Stack --change-set-name $name
  Write-Host "Making it. The certificate and CloudFront take 5 to 15 minutes"
  do { Start-Sleep -Seconds 15; $state = (Invoke-Aws cloudformation describe-stacks --stack-name $Stack).Stacks[0].StackStatus } while ($state -like "*IN_PROGRESS")
  if ($state -notin "CREATE_COMPLETE", "UPDATE_COMPLETE") { Stop-Here "AWS ended with $state. The reason is in the AWS console, CloudFormation, us-east-1, stack $Stack, Events" }
}

npm run -s build; if ($LASTEXITCODE) { Stop-Here "the page could not be built" }
$out = @{}; (Invoke-Aws cloudformation describe-stacks --stack-name $Stack).Stacks[0].Outputs | ForEach-Object { $out[$_.OutputKey] = $_.OutputValue }
# The type is given for each kind of file: Windows can call a script plain text, and then the page stays empty.
# The entry page goes last and is never kept by a browser; the other names change with their content.
foreach ($k in @(@("js", "text/javascript"), @("css", "text/css"), @("svg", "image/svg+xml"), @("png", "image/png"), @("woff2", "font/woff2"))) {
  & aws s3 cp apps/explorer/dist "s3://$($out.Bucket)" --recursive --exclude "*" --include "*.$($k[0])" --content-type $k[1] --cache-control "public,max-age=31536000,immutable" --only-show-errors
  if ($LASTEXITCODE) { Stop-Here "the upload failed" }
}
& aws s3 cp apps/explorer/dist/index.html "s3://$($out.Bucket)/index.html" --content-type "text/html; charset=utf-8" --cache-control "no-cache" --only-show-errors
if ($LASTEXITCODE) { Stop-Here "the upload failed" }
$null = Invoke-Aws cloudfront create-invalidation --distribution-id $out.Distribution --paths "/index.html" "/"

# Look at it the way a visitor does. A new name can take some minutes to be known everywhere.
$local = [IO.File]::ReadAllText((Join-Path (Get-Location) "apps/explorer/dist/index.html")); $script = [regex]::Match($local, 'src="\./([^"]+\.js)"').Groups[1].Value
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
for ($i = 0; $i -lt 40; $i++) {
  try {
    $page = Invoke-WebRequest "$($out.Url)/" -UseBasicParsing; $js = Invoke-WebRequest "$($out.Url)/$script" -UseBasicParsing
    if ($page.Content.Contains($script) -and $page.Headers["Content-Security-Policy"] -and "$($js.Headers['Content-Type'])" -like "text/javascript*") { Write-Host "Online: $($out.Url)" -ForegroundColor Green; exit 0 }
  } catch { }
  Start-Sleep -Seconds 15
}
Stop-Here "everything is uploaded, but $($out.Url) does not show the new version yet. Try the address again in some minutes"
