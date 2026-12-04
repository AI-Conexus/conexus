---
description: The second preparation of the AWS account, so the Release publishes the copy platform.
---

# Run the second preparation of the AWS account for the copy platform

What only an administrator does, after the [first preparation](aws-conta-de-laboratorio.md), so that
the Release publishes the copy platform (decision E). Firstmate runs it, with the founder's word.
Never on the official account.

## Prerequisites

Do it once, after the Release already publishes the platform and before the first Release that brings
the copy
([the first copy reaches the lake](https://github.com/AI-Conexus/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/a-primeira-copia-chega-ao-lago.md), U6).
The commands run at the commit that brings U6, in the region of `AWS_REGION`, the same as the
`conexus-preparacao` stack.

## Steps

1. The ECS service-linked role, which the CDK execution policy does not create:
   `aws iam get-role --role-name AWSServiceRoleForECS`. If it answers `NoSuchEntity`:
   `aws iam create-service-linked-role --aws-service-name ecs.amazonaws.com`.
2. See what changes before you change it:

   ```sh
   pnpm exec cdk diff PreparationStack --profile <profile> --region <region>
   ```

   Result: only three changes. The `CopyRepository` repository comes in, the
   `ReleaseRoleDefaultPolicy` policy comes in with the push to the repository, and the
   `conexus-cdk-execucao-copia` policy (`CdkCopyExecution`) comes in, with `TheCopyCluster`,
   `TheCopyTaskDefinition`, `TaskDefinitionsHaveNoResource`, `TheCopyQueues`, `TheCopyRule`,
   `ReadTheCopyNetwork`, `CreateTheCopyNetwork`, `TagTheCopyNetworkOnCreate`, `TheCopyNetwork` and
   `TheCopyLogs`. It stays outside `conexus-cdk-execucao` because a managed policy fits in 6,144
   characters. Any other change goes back to firstmate.
3. Run the preparation again, with the command of step 1 of the first one and `--region <region>`.
   Result: `conexus-preparacao` in `UPDATE_COMPLETE`, and
   `aws ecr describe-repositories --repository-names conexus-copia` shows `IMMUTABLE`.
4. Bootstrap again, only in the platform region, with both policies:

   ```sh
   pnpm exec cdk bootstrap aws://<account>/<region> --profile <profile> \
     --cloudformation-execution-policies \
     arn:aws:iam::<account>:policy/conexus-cdk-execucao,arn:aws:iam::<account>:policy/conexus-cdk-execucao-copia
   ```

   Result: the role `cdk-hnb659fds-cfn-exec-role-<account>-<region>` with both, and nothing else.
5. The first Release after this builds the image, publishes it to `conexus-copia` and only then
   publishes the platform. Result: `conexus-plataforma` in `UPDATE_COMPLETE`, with the outputs
   `CopyClusterArn`, `CopyTaskFamily`, `CopyQueueUrl`, `CopySubnets` and `CopySecurityGroup`.
6. The lakes that already exist do not have the writing role. Delete them and create them again with
   the Central button (T.5 of the card).

## The permissions that apply to `*`

The copy network is the only piece whose name CDK does not fix, and each EC2 action is limited only
to the stack's region. What changes or deletes the network (`TheCopyNetwork`) applies only where the
tag `aws:cloudformation:stack-name` is `conexus-plataforma`. CloudFormation puts that tag in the very
call that creates each piece, and nobody writes a tag that starts with `aws:`. The account's default
VPC stays out of reach.

These stay on `*`, because the piece does not exist yet to have a tag:

- **The reads** (`ReadTheCopyNetwork`), only `Describe*`.
- **The creations** (`CreateTheCopyNetwork`): the VPC, the subnet, the gateway, the route table and
  the security group.
- **The tag on creation** (`TagTheCopyNetworkOnCreate`), only when `ec2:CreateAction` is one of those
  creations.

`ecs:DeregisterTaskDefinition` and `ecs:DescribeTaskDefinition` also stay on `*`: ECS accepts neither
a family ARN nor a tag condition on these two actions.
