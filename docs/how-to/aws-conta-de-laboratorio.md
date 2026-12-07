---
description: Prepare the AWS lab account for Publish.
---

# Prepare the AWS lab account

What only an administrator does, once, so that Publish publishes the lake platform with no stored
key. Decisions: [0073](../decisions/lakehouse/0073-platform-by-cdk-one-stack-per-company.md) and
[0075](../decisions/lakehouse/0075-how-the-hub-reaches-aws.md). Firstmate runs it, with the
founder's word. Never on the official account.

## Prerequisites

The commands run in `infra/aws/`, after `pnpm install --frozen-lockfile`. `<empty-region>` is a region
without the `S3 Tables` link to Athena, `<profile>` is the administrator profile, and `<parameters>`
are `--parameters BudgetUsd=<value> --parameters AlarmEmail=<email> --parameters
HubSourceIp=<server address>/32`. None of this goes into the repository. In Lake Formation
snapshots, an empty `AuthorizedSessionTagValueList` equals an absent one
([DataLakeSettings](https://docs.aws.amazon.com/lake-formation/latest/APIReference/API_DataLakeSettings.html)):
compare them with `jq -S '.DataLakeSettings | .AuthorizedSessionTagValueList //= []'`.

## 1. The preparation

```sh
pnpm exec cdk deploy PreparationStack --profile <profile> --parameters GitHubRepository=developmentconexus-ops@306942867/conexus@1417749446
```

Result: `conexus-preparacao` in `CREATE_COMPLETE`, with the GitHub OIDC provider, the role
`conexus-release`, the user `conexus-hub-chave` without a key and the policy `conexus-cdk-execucao`.

## 2. The CDK bootstrap, in both regions

Choose `<empty-region>`: a region where `aws glue get-catalog --catalog-id s3tablescatalog` answers
`EntityNotFoundException`; note it in the pull request. If the account refuses every region outside
us-east-2, the link test (P2) goes back to firstmate.

```sh
for region in <empty-region> us-east-2; do
  pnpm exec cdk bootstrap aws://<account>/$region --profile <profile> \
    --cloudformation-execution-policies arn:aws:iam::<account>:policy/conexus-cdk-execucao
done
```

Result: the `CDKToolkit` stack in each region, and the role `cdk-hnb659fds-cfn-exec-role-<account>-<region>`
with only `conexus-cdk-execucao`, without `AdministratorAccess`.

## 3. The Hub's key, only before the Hub uses the lake

With the founder's word and the server port opened by them:

```sh
aws iam create-access-key --user-name conexus-hub-chave --profile <profile>
```

The key goes, in the form of the SDK credentials file, to `/etc/conexus/secrets/hub_aws_credentials`
on the server, with owner uid 1000 and mode 600; the Hub reads the path from
`AWS_SHARED_CREDENTIALS_FILE` (security S31). Result: `stat` confirms it, and the key is in no other
file.

## 4. In us-east-2, replace the hand-made pieces (decision H)

Budget and monitor apply to the whole account, so only one platform stands at a time: step 6 ends
before this one and has already removed the hand-made monitor.

1. `aws lakeformation get-data-lake-settings --region us-east-2 > antes.json`.
2. Check that no lake uses the link: `aws glue get-catalogs --parent-catalog-id s3tablescatalog`
   returns empty. Then delete the catalog (`aws glue delete-catalog --catalog-id s3tablescatalog`),
   the grants of `list-permissions --resource-type DATA_LOCATION` on
   `arn:aws:s3tables:us-east-2:<account>:bucket/*` and finally the registration
   (`aws lakeformation deregister-resource`). Result: `list-permissions` empty.

   ```sh
   aws lakeformation revoke-permissions --region us-east-2 --principal DataLakePrincipalIdentifier=<principal> \
     --permissions DATA_LOCATION_ACCESS --permissions-with-grant-option DATA_LOCATION_ACCESS \
     --resource '{"DataLocation":{"ResourceArn":"arn:aws:s3tables:us-east-2:<account>:bucket/*"}}'
   ```
3. Delete the monitor again as before step 6, then run
   `pnpm exec cdk deploy PlatformStack --region us-east-2 --profile <profile> <parameters>`.
4. Check that the budget and the monitor `conexus-gasto-fora-do-normal` exist and that the warning
   email arrives. Only then delete the budget `conexus-lab-mensal` and the role
   `conexus-lab-lf-s3tables`.
5. `get-data-lake-settings` again: equal to `antes.json`, with only `conexus-cfn` added to
   `DataLakeAdmins`.

## 5. The variables and secrets of the `production` environment

```sh
gh variable set AWS_ROLE_ARN --env production --body arn:aws:iam::<account>:role/conexus-release
gh variable set AWS_REGION --env production --body us-east-2
gh variable set AWS_BUDGET_USD --env production --body <value>
gh secret set AWS_ALARM_EMAIL --env production
gh secret set HUB_SOURCE_IP --env production
```

The last two are secrets, so the public run log masks them: type the email and `<server address>/32`
when asked. Without them the platform keeps the values it has.

Result: `gh variable list --env production` shows three, and `gh secret list --env production` the
two.

The Release role trusts every job of the environment, which accepts only `main` and tags:

```sh
gh api repos/developmentconexus-ops/conexus/environments/production/deployment-branch-policies \
  --jq '.branch_policies[] | [.type, .name] | @tsv'
```

Result: only `branch main` and `tag v*`. Add a missing one with `gh api -X POST`, with
`-f name=main -f type=branch` or `-f name='v*' -f type=tag`.

## 6. In the empty region: test the link and remove it

The account accepts only one service spend monitor, and the quota does not rise: before each
platform deploy, the monitor of `aws ce get-anomaly-monitors` with `MonitorDimension` `SERVICE` goes
(`aws ce delete-anomaly-monitor --monitor-arn <arn>`), and the hand-made budget covers the gap
(L.14 of the card).

```sh
export AWS_REGION=<empty-region> AWS_PROFILE=<profile>
aws lakeformation get-data-lake-settings > antes.json
pnpm exec cdk deploy PlatformStack <parameters>
aws lakeformation get-data-lake-settings > depois.json
```

Result: `depois.json` is `antes.json` with only `conexus-cfn` added to `DataLakeAdmins`;
`get-catalog` shows both default permissions empty and `AllowFullTableExternalDataAccess` as `False`.
When the test is done:

```sh
pnpm exec cdk destroy PlatformStack
aws cloudformation delete-stack --stack-name CDKToolkit
for b in conexus-receitas-<account>-<empty-region> cdk-hnb659fds-assets-<account>-<empty-region>; do
  for kind in Versions DeleteMarkers; do
    objects="$(aws s3api list-object-versions --bucket "$b" --output json \
      --query "{Objects: ${kind}[].{Key: Key, VersionId: VersionId}}")"
    if [ "$(jq '.Objects | length' <<<"$objects")" -gt 0 ]; then
      aws s3api delete-objects --bucket "$b" --delete "$objects"
    fi
  done
  aws s3api delete-bucket --bucket "$b"
done
```

Result: `get-data-lake-settings` equal to `antes.json`, `get-catalog` with `EntityNotFoundException`,
`list-resources`, `list-permissions --resource-type DATA_LOCATION` and
`describe-log-groups --log-group-name-prefix conexus-` empty, and no `conexus-` or `cdk-` stack or
bucket in the region. No later deploy runs in it. A `destroy` stopped at
`TableBucketsLocationGrant` goes back to firstmate, who revokes the grant.
