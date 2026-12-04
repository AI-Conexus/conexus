---
description: The third preparation of the AWS account, so the Release creates the bucket of the stopping point.
---

# Run the third preparation of the AWS account for the stopping point bucket

What only an administrator does, after the [second preparation](aws-segunda-preparacao.md), so that
the Release creates the `conexus-estado-<account>-<region>` bucket, where the copy keeps the stopping
point. Without it, Publish stops at a denied `s3:CreateBucket` and the platform rolls back (issue
1413). Firstmate runs it, with the founder's word. Never on the official account.

## Prerequisites

Do it once, before the next Publish. The commands run in `infra/aws/`, after
`pnpm install --frozen-lockfile`, at a commit of `main` that already brings the `TheStoppingPointsBucket`
statement, in the region of `AWS_REGION`, the same as the `conexus-preparacao` stack.

## Steps

1. Check what the failed Publish left:

   ```sh
   aws cloudformation describe-stacks --stack-name conexus-plataforma \
     --query 'Stacks[0].StackStatus' --output text --profile <profile> --region <region>
   aws s3api head-bucket --bucket conexus-estado-<account>-<region> \
     --profile <profile> --region <region>
   ```

   Result: `UPDATE_ROLLBACK_COMPLETE`, and `head-bucket` answers `404`: the bucket was never born.
   Any other answer goes back to firstmate. The stack keeps the bucket it created (`Retain`), and one
   that was left would make Publish stop at a name already in use.
2. See what changes before you change it:

   ```sh
   pnpm exec cdk diff PreparationStack --profile <profile> --region <region>
   ```

   Result: only one resource changes, `[~] AWS::IAM::ManagedPolicy CdkCopyExecution`, the
   `conexus-cdk-execucao-copia` policy. In the `PolicyDocument`, after `TheCopyLogs`, the
   `TheStoppingPointsBucket` statement comes in: `Allow`, on the resource
   `arn:${AWS::Partition}:s3:::conexus-estado-${AWS::AccountId}-${AWS::Region}`, with these actions and
   no other:

   ```text
   s3:CreateBucket
   s3:DeleteBucket
   s3:PutEncryptionConfiguration
   s3:PutLifecycleConfiguration
   s3:PutBucketPublicAccessBlock
   s3:PutBucketVersioning
   s3:PutBucketPolicy
   s3:DeleteBucketPolicy
   s3:PutBucketTagging
   s3:TagResource
   s3:UntagResource
   s3:ListBucket
   s3:ListTagsForResource
   s3:GetAccelerateConfiguration
   s3:GetAnalyticsConfiguration
   s3:GetBucketAbac
   s3:GetBucketAcl
   s3:GetBucketCORS
   s3:GetBucketLogging
   s3:GetBucketMetadataTableConfiguration
   s3:GetBucketNotification
   s3:GetBucketObjectLockConfiguration
   s3:GetBucketOwnershipControls
   s3:GetBucketPolicy
   s3:GetBucketPublicAccessBlock
   s3:GetBucketTagging
   s3:GetBucketVersioning
   s3:GetBucketWebsite
   s3:GetEncryptionConfiguration
   s3:GetIntelligentTieringConfiguration
   s3:GetInventoryConfiguration
   s3:GetLifecycleConfiguration
   s3:GetMetricsConfiguration
   s3:GetReplicationConfiguration
   ```

   Any other change goes back to firstmate.
3. Run the preparation again, with the command of step 1 of the
   [first one](aws-conta-de-laboratorio.md) and `--region <region>`. Result: `conexus-preparacao` in
   `UPDATE_COMPLETE`. The bootstrap does not run again: the execution role already has the policy.
4. Check what CloudFormation can now do:

   ```sh
   aws iam simulate-principal-policy --profile <profile> \
     --policy-source-arn arn:aws:iam::<account>:role/cdk-hnb659fds-cfn-exec-role-<account>-<region> \
     --resource-arns arn:aws:s3:::conexus-estado-<account>-<region> \
     --action-names s3:CreateBucket s3:PutEncryptionConfiguration s3:PutLifecycleConfiguration \
       s3:PutBucketPublicAccessBlock s3:PutBucketVersioning s3:PutBucketPolicy s3:PutBucketTagging \
     --query 'EvaluationResults[].[EvalActionName,EvalDecision]' --output text
   ```

   Result: all seven `allowed`.
5. The next Publish publishes the platform. Result: `conexus-plataforma` in `UPDATE_COMPLETE`, and
   `aws s3api get-bucket-versioning --bucket conexus-estado-<account>-<region>` answers `Enabled`. If
   it stops again at a denied permission, the CloudFormation event goes back to firstmate, and step 1
   repeats before another attempt.

## What the statement reaches

Only the bucket of that name, and no action on an object: CloudFormation does not read, write or
delete a stopping point. `s3:ListBucket` lets it list object names, and CloudFormation needs it to
know whether the bucket exists. `s3:PutBucketPolicy` lets it change who gets into the bucket, the
price of CloudFormation configuring it.
