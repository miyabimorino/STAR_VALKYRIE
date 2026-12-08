# Security Specification & Dirty Dozen Threat Model

## 1. Data Invariants
- Every user root document `/users/{userId}` can only be read, created, or updated by the matching verified Firebase user (`request.auth.uid == userId`). Directory listing of `/users` is forbidden.
- Every sprite override `/users/{userId}/sprites/{spriteId}` requires an existing `/users/{userId}` parent document, `ownerId == request.auth.uid`, integer `tileId` (`0..254`) matching `spriteId`, and a bounded base64 PNG `dataUrl` (`^data:image/png;base64,[A-Za-z0-9+/=]+$`, max 16,384 bytes).
- Every custom stage `/users/{userId}/stages/{stageId}` requires an existing `/users/{userId}` parent document, `ownerId == request.auth.uid`, bounded `totalRows` (`15..200`), bounded flat `tiles` array (`size == totalRows * 10`, max 2000), and bounded `groundTargets` / `enemySpawns` arrays (`max 400`).
- Server-enforced timestamps (`createdAt == request.time`, `updatedAt == request.time`) and immutable `ownerId` / `createdAt` prevent backdating and ownership hijacking.

## 2. The Dirty Dozen Adversarial Payloads
1. **Unauthenticated Read/Write**: Unauthenticated request reading `/users/u1/sprites/0` -> `PERMISSION_DENIED`.
2. **Cross-User Sprite Read**: Signed-in `u2` reading `/users/u1/sprites/0` -> `PERMISSION_DENIED`.
3. **Cross-User List Enumeration**: Signed-in `u2` listing `/users` or `/users/u1/sprites` -> `PERMISSION_DENIED`.
4. **Unverified Email Write**: Signed-in user with `email_verified: false` creating `/users/u1/sprites/0` -> `PERMISSION_DENIED`.
5. **Owner Spoofing on Create**: Signed-in `u1` creating `/users/u1/sprites/0` with `ownerId: "u2"` -> `PERMISSION_DENIED`.
6. **Shadow / Ghost Field Injection**: Creating `/users/u1/sprites/0` with extra `{ isAdmin: true }` -> `PERMISSION_DENIED`.
7. **Immutable Field Tampering on Update**: Updating `/users/u1/sprites/0` while altering `ownerId`, `tileId`, or `createdAt` -> `PERMISSION_DENIED`.
8. **Client-Forged Timestamp**: Creating `/users/u1/sprites/0` with client-supplied past `createdAt` != `request.time` -> `PERMISSION_DENIED`.
9. **XSS / Malicious Data URL Injection**: Creating `/users/u1/sprites/0` with `dataUrl: "data:text/html,<script>..."` -> `PERMISSION_DENIED`.
10. **Denial-of-Wallet Oversized Payload**: Creating `/users/u1/sprites/0` with 1MB `dataUrl` (> 16384 chars) or `/users/u1/stages/custom_main` with 50,000 `tiles` -> `PERMISSION_DENIED`.
11. **Path Variable ID Poisoning**: Creating `/users/u1/sprites/../../other` or 500-char `stageId` -> `PERMISSION_DENIED`.
12. **Orphaned Subcollection Write**: Creating `/users/u1/sprites/0` when parent `/users/u1` does not exist -> `PERMISSION_DENIED`.
