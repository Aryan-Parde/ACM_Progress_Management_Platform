# Storage Architecture (Local Folder & GitHub Repository)

## StorageService Contract
Every backend repository operation goes through `StorageService`:
- `read(path)` / `readJson<T>(path)` / `readText(path)`
- `write(path, data, expectedSha?, commitMessage?)`
- `delete(path, expectedSha, commitMessage?)`
- `list(dirPath)`
- `updateJson<T>(path, updater, commitMessage?, maxRetries?)`

## Concurrency & Caching Guarantees
1. **Per-path Write Queue**: Overlapping writes to the same file path are serialized sequentially.
2. **SHA-1 Optimistic Concurrency**: Both `LocalFileStorageService` and `GitHubStorageService` enforce `expectedSha` checks and throw `ConflictError` (HTTP 409) on mismatch.
3. **In-Memory TTL Cache**: Reads are cached briefly and invalidated automatically on write/delete.
4. **Credential Isolation**: Passwords, invite tokens, and reset tokens are stored in an isolated `AuthStore` outside `acm-codehub-data` so secrets are never written to JSON data repositories.

## Migrating from Local Folder to GitHub
Set in `apps/backend/.env`:
```env
STORAGE_DRIVER=github
GITHUB_TOKEN=<pat>
GITHUB_OWNER=<org-or-user>
GITHUB_REPO=acm-codehub-data
GITHUB_BRANCH=main
```
Push the contents of `acm-codehub-data/` to your private GitHub repository and restart the backend.
