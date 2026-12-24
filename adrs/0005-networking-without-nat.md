# 0005. Networking without a NAT gateway

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

A NAT gateway costs roughly $33/month even when idle. VPC interface endpoints cost ~$7/month each per AZ, and Fargate would need several (ECR, Logs, Secrets Manager, SQS, EventBridge), which usually costs *more* than NAT. We still want to be able to test a "proper" private setup.

## Decision

- **Fargate tasks run in public subnets with a public IP.** Security groups allow inbound traffic **only from the internal ALB or Service Connect peers**, so tasks can reach out but cannot be reached from the internet.
- **Databases run in isolated subnets** with no route to the internet.
- **S3 and DynamoDB gateway endpoints** (free) are always enabled.
- **The ALB is internal**, reachable only from CloudFront via a VPC origin ([0009](0009-edge-and-public-api.md)).
- **A `privateNetworking` CDK flag** adds private subnets and a NAT gateway and moves tasks into them. It's turned on for short test windows only.

## Consequences

- No inbound exposure, without paying for NAT.
- Public IPv4 addresses cost ~$3.60/month per task.
- Outbound traffic from tasks isn't centrally controlled. Acceptable for this project.

## Alternatives considered

- **Private subnets + NAT.** The textbook setup, too expensive to leave running.
- **Private subnets + interface endpoints.** Costs more than NAT at this scale.
- **IPv6-only with an egress-only gateway.** Promising and free, but AWS service endpoint support is uneven; revisit later.
