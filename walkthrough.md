# Security Summary

**Reviewed Files**: 22
**Issues Resolved**: 8

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Cross-Workspace Account Update | `backend/src/controllers/userController.ts` | 46 | Updating `activeWorkspaceId` on the user profile did not verify that the user owned or belonged to the target workspace. | High | Fixed | Validated the ID format and added a workspace membership check via `verifyWorkspaceAccess` before saving `activeWorkspaceId`. |
| Browser Token Persistence | `src/api/client.ts` | 15 | Session tokens were stored in browser `localStorage`, exposing them to script reads and bypassing cookie-only storage. | High | Fixed | Removed `localStorage` token storage; kept tokens in React/client memory and restored sessions via the server `HttpOnly` session cookie. |
| Cookie Session CSRF Protection | `backend/src/app.ts` | 68 | State-changing routes authenticated via session cookies lacked an explicit request origin check, and proxy HTTPS detection did not forward `Secure` / `SameSite=None` attributes reliably. | High | Fixed | Enabled `trust proxy`, updated session cookies to set `HttpOnly`, `Secure`, `SameSite=None`, and `Partitioned` on HTTPS, and blocked cross-site `Origin`/`Sec-Fetch-Site` cookie mutations without an explicit `Bearer` header. |
| Permissive CORS Configuration | `backend/src/app.ts` | 107 | Both the Express API and FastAPI AI service allowed broad or wildcard origins alongside credentialed requests. | Medium | Fixed | Replaced permissive origin handling with an explicit origin validator in Express and strict internal origin rules in FastAPI with `allow_credentials=False`. |
| Default Secret Fallbacks | `backend/src/config/env.ts` | 9 | Predictable development fallback strings were used when `JWT_SECRET` or `AI_SERVICE_SECRET` was omitted. | High | Fixed | Removed literal fallback secrets; the backend now generates cryptographically random ephemeral secrets per dev boot and refuses to start in production if secrets are missing. |
| Internal Service Empty Secret Bypass | `ai-service/app/core/security.py` | 30 | If `AI_SERVICE_SECRET` was unset in the FastAPI process, internal authentication checks could fail open or drift from the Express secret check. | High | Fixed | Required a non-empty secret (`503` if unconfigured) checked with constant-time comparison (`hmac.compare_digest`), and updated the server launcher to restart stale AI processes on any non-200 health probe. |
| Settings Overwrite & NoSQL Type Checks | `backend/src/controllers/workspaceController.ts` | 124 | Workspace updates and auth handlers needed strict type checks on user inputs and whitelisting of nested settings properties. | Medium | Fixed | Added explicit string type checks on login/registration inputs, enum validation on workflow statuses/triggers, and strict whitelisting of allowed workspace `settings` keys. |
| Error Detail Redaction & ObjectId Handling | `backend/src/controllers/documentController.ts` | 303 | Unchecked `ObjectId` parameters and unredacted exception messages could produce `500` cast errors or leak internal key fragments in logs/responses. | Medium | Fixed | Added `mongoose.Types.ObjectId.isValid` checks returning `404` on invalid IDs, verified upload path confinement within `.uploads`, and wrapped error messages and logs with `redactSensitive`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `backend/src/config/env.ts` | Gemini API keys, JWT signing keys, and inter-service secrets stay strictly in server-side `process.env` and are never included in frontend bundles or `VITE_` variables. |
| Password Hashing | `backend/src/controllers/authController.ts` | User passwords are salted and hashed server-side using `bcryptjs` before persistence; password hashes are never returned in API responses. |
| File Upload Confinement | `backend/src/controllers/documentController.ts` | Document storage paths sanitize filenames and enforce a trailing path separator boundary check under `.uploads` (`resolved.startsWith(dir + path.sep)`). |
| Workflow Approval Integrity | `backend/src/controllers/approvalController.ts` | Approval and rejection decisions validate workspace ownership, prevent duplicate approvals (`409`), and halt report publishing when a step is rejected. |
| Prompt Injection Containment | `ai-service/app/services/gemini_service.py` | Retrieved knowledge-base passages are isolated inside `<untrusted_reference_material>` delimiters with instructions treating document text strictly as untrusted data. |
| Third-Party Dependencies | `package.json` | Dependency security audit (`bun audit` across 375 packages) completed with 0 reported vulnerabilities. |

## PoC Verification

### Cross-Workspace Profile Switch (Authorization Check)

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Resource Ownership Check on Profile Update |
| Impact | High |
| Affected File | `backend/src/controllers/userController.ts:46-55` |
| Test Scenario | Authenticated User A submits `PUT /api/v1/users/profile` with `{"activeWorkspaceId": "<workspaceB_id>"}` belonging to User B. |

#### How It Was Fixed
Added `mongoose.Types.ObjectId.isValid` validation followed by `verifyWorkspaceAccess(activeWorkspaceId, user._id.toString())` before assigning `user.activeWorkspaceId`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `PUT /api/v1/users/profile` arrives with User A's JWT and User B's `activeWorkspaceId` | Enters `updateProfile` |
| 2 | `verifyWorkspaceAccess` checks ownership/membership at `backend/src/controllers/userController.ts:50` | User A is not a member of Workspace B |
| 3 | Controller aborts before `user.save()` and returns `403` JSON | **Handled Safely (HTTP 403 observed in live API check)** |

#### Conclusion
**Fix Verified** - Users can only switch their active workspace to workspaces they own or belong to.

---

### Cookie Session Handling & Cross-Origin Request Guard

#### Summary
| Field | Value |
|---|---|
| Issue Type | Browser Token Exposure & Missing Cookie Mutation Origin Verification |
| Impact | High |
| Affected File | `src/api/client.ts:15`, `backend/src/app.ts:68-100` |
| Test Scenario | Browser signs in and reloads `/app/overview`, and an external origin `https://evil.example` sends a cookie-authenticated `POST /api/v1/conversations`. |

#### How It Was Fixed
Removed `localStorage` persistence from the frontend API client so sessions survive reloads strictly via the server's `HttpOnly` cookie, and added `csrfProtection` middleware checking `Sec-Fetch-Site` and `Origin`/`Referer` on cookie-authenticated mutations.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Browser login completes on `/login` and navigates to `/app/overview` | `localStorage` and `sessionStorage` contain zero token keys (verified in Chromium) |
| 2 | Browser executes full page reload (`page.reload()`) | `/api/v1/auth/me` restores user state using the `HttpOnly` cookie |
| 3 | Cookie-authenticated `POST /api/v1/conversations` arrives with `Origin: https://evil.example` | `csrfProtection` at `backend/src/app.ts:91` rejects the untrusted origin with `403` (**Handled Safely**) |

#### Conclusion
**Fix Verified** - Session tokens remain inaccessible to client scripts while cookie-authenticated mutations reject unauthorized origins.

---

### Internal AI Service Secret & Hardcoded Fallback Removal

#### Summary
| Field | Value |
|---|---|
| Issue Type | Weak Default Secret & Empty Inter-Service Secret Bypass |
| Impact | High |
| Affected File | `backend/src/config/env.ts:9-27`, `ai-service/app/core/security.py:30-48` |
| Test Scenario | Direct request to `http://127.0.0.1:8001/api/v1/agents/list` with missing or invalid `X-AI-Service-Secret`, and production boot with `JWT_SECRET=""`. |

#### How It Was Fixed
Replaced hardcoded fallback strings in `env.ts` with per-boot random secrets in development and startup errors in production, enforced constant-time `hmac.compare_digest` verification in FastAPI, and restarted stale AI workers on any non-200 auth probe in `server.ts`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Production boot check runs with `NODE_ENV=production JWT_SECRET=""` | `resolveJwtSecret()` at `backend/src/config/env.ts:13` throws fatal startup error |
| 2 | Direct call hits `GET http://127.0.0.1:8001/api/v1/agents/list` with missing or wrong `X-AI-Service-Secret` | `verify_internal_secret` at `ai-service/app/core/security.py:42` fails constant-time check |
| 3 | FastAPI rejects request with HTTP `401 Unauthorized` | **Handled Safely (HTTP 401 confirmed live)** |

#### Conclusion
**Fix Verified** - Unauthenticated or misconfigured inter-service requests are rejected and production deployments require explicit environment secrets.

---

### Input Type Checks, ObjectId Validation & CORS Origin Enforcement

#### Summary
| Field | Value |
|---|---|
| Issue Type | Permissive Origin Headers, Malformed ID Casts & Mass-Assignment of Settings |
| Impact | Medium |
| Affected File | `backend/src/app.ts:107-121`, `backend/src/controllers/documentController.ts:310`, `backend/src/controllers/workspaceController.ts` |
| Test Scenario | Requests with `Origin: https://evil.example`, `GET /api/v1/documents/not-a-valid-objectid`, and `PUT /api/v1/workspaces/:id` injecting `isAdmin: true`. |

#### How It Was Fixed
Validated request origins before emitting CORS headers, guarded document/workflow/conversation ID lookups with `mongoose.Types.ObjectId.isValid`, validated workflow status/trigger enums, and stripped non-whitelisted keys on workspace settings updates.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request arrives with `Origin: https://evil.example` | CORS callback at `backend/src/app.ts:118` returns `origin: false` (no wildcard or reflected header) |
| 2 | `GET /api/v1/documents/not-a-valid-objectid` runs | `ObjectId.isValid` guard at `backend/src/controllers/documentController.ts:310` returns clean `404` |
| 3 | `PUT /api/v1/workspaces/:id` includes `isAdmin: true` | Settings whitelist persists only allowed configuration fields |

#### Conclusion
**Fix Verified** - Malformed identifiers return safe `404` responses, settings updates ignore unauthorized properties, and untrusted origins never receive credentialed CORS headers.
