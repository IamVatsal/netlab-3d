# Security Specification — NetLab 3D

## 1. Data Invariants
- Every saved topology document in `/topologies/{topologyId}` must belong to a verified authenticated user (`ownerUid == request.auth.uid` and `request.auth.token.email_verified == true`).
- `topologyId` must strictly match `^[a-zA-Z0-9_\-]+$` with length <= 128.
- `nodes` is capped at 50 elements and `links` at 120 elements to prevent resource exhaustion.
- `ownerUid` and `createdAt` are immutable once created.
- `createdAt` and `updatedAt` must equal `request.time`.

## 2. Adversarial Payloads Tested
1. Unauthenticated read/write -> Denied by `isSignedIn()`.
2. Unverified email write -> Denied by `email_verified == true`.
3. Owner spoofing (`ownerUid != request.auth.uid`) -> Denied by `isValidTopology()`.
4. Shadow/ghost field injection (`isAdmin: true`) -> Denied by `keys().hasOnly(...)`.
5. Oversized `topologyId` (>128 chars or path traversal) -> Denied by `isValidId()`.
6. Oversized `name` (>80 chars) or empty `name` -> Denied by string size bounds.
7. Invalid `routingAlgorithm` / `queueAlgorithm` / `protocol` enum -> Denied by allowlist check.
8. Out-of-range `globalNoise` (<0 or >100) -> Denied by numeric bounds.
9. Oversized `nodes` (>50) or `links` (>120) -> Denied by array size guard.
10. Cross-user `get` or `list` query -> Denied by `resource.data.ownerUid == request.auth.uid`.
11. Timestamp backdating (`createdAt != request.time`) -> Denied by temporal integrity check.
12. Mutating `ownerUid` or `createdAt` on update -> Denied by immutability and `affectedKeys().hasOnly(...)` guards.
