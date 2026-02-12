# Security Hardening Implementation Guide

Quick-start implementations for the recommended security enhancements.

---

## 🚀 Phase 1 Implementations

### 1. Redis-Based Rate Limiting

**Install Dependencies:**
```bash
npm install @upstash/ratelimit redis
```

**Create `lib/rate-limit-redis.ts`:**
```typescript
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

// Initialize Redis client
const redis = new Redis({
  url: process.env.UPSTASH_REDIS_URL || "",
  token: process.env.UPSTASH_REDIS_TOKEN || "",
});

// API rate limiter - 100 requests per minute
export const apiLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(100, "1 m"),
  analytics: true,
  prefix: "api",
});

// Auth rate limiter - 5 requests per 15 minutes
export const authLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(5, "15 m"),
  analytics: true,
  prefix: "auth",
});

// Upload rate limiter - 10 requests per minute
export const uploadLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(10, "1 m"),
  analytics: true,
  prefix: "upload",
});

// Brute force limiter - 10 failed attempts per hour
export const bruteforceLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(10, "1 h"),
  analytics: true,
  prefix: "brute_force",
});
```

**Update `lib/api-utils.ts`:**
```typescript
import { apiLimiter, authLimiter } from "./rate-limit-redis";

export async function withRateLimit(
  request: NextRequest,
  identifier: string,
  limiter = apiLimiter
) {
  const ip = request.ip || "unknown";
  const key = `${identifier}:${ip}`;

  try {
    const { success, remaining, reset } = await limiter.limit(key);

    if (!success) {
      logger.securityEvent("Rate limit exceeded", { key, ip });
      return {
        success: false,
        response: new Response(
          JSON.stringify({
            error: "Too many requests. Please try again later.",
            retryAfter: reset ? Math.ceil((reset - Date.now()) / 1000) : 60,
          }),
          {
            status: 429,
            headers: {
              "Retry-After": reset
                ? Math.ceil((reset - Date.now()) / 1000).toString()
                : "60",
            },
          }
        ),
      };
    }

    return { success: true, remaining };
  } catch (error) {
    // Fallback to graceful degradation
    logger.error("Rate limiter error", error);
    return { success: true }; // Allow request, log for monitoring
  }
}
```

**Environment Variables (`.env.production`):**
```env
UPSTASH_REDIS_URL=https://...
UPSTASH_REDIS_TOKEN=...
```

---

### 2. Sentry Error Monitoring

**Install Dependencies:**
```bash
npm install @sentry/nextjs
```

**Initialize `sentry.client.config.ts`:**
```typescript
import * as Sentry from "@sentry/nextjs";

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate:
    process.env.NEXT_PUBLIC_ENVIRONMENT === "production" ? 0.1 : 1.0,
  debug: process.env.NEXT_PUBLIC_ENVIRONMENT !== "production",
  environment: process.env.NEXT_PUBLIC_ENVIRONMENT || "development",
  
  // Security options
  attachStacktrace: true,
  maxBreadcrumbs: 50,
  
  // Filter out sensitive data
  beforeSend(event) {
    // Remove PII
    if (event.request) {
      event.request.cookies = undefined;
      event.request.headers = undefined;
    }
    if (event.contexts?.response) {
      event.contexts.response.cookies = undefined;
    }
    return event;
  },
});
```

**Initialize `sentry.server.config.ts`:**
```typescript
import * as Sentry from "@sentry/nextjs";

Sentry.init({
  dsn: process.env.SENTRY_DSN,
  tracesSampleRate: process.env.ENVIRONMENT === "production" ? 0.1 : 1.0,
  environment: process.env.ENVIRONMENT || "development",
  
  // Capture unhandled exceptions
  integrations: [
    new Sentry.Integrations.Http({ tracing: true }),
    new Sentry.Integrations.OnUncaughtException(),
    new Sentry.Integrations.OnUnhandledRejection(),
  ],
});
```

**Update `lib/logger.ts`:**
```typescript
import * as Sentry from "@sentry/nextjs";

export class Logger {
  securityEvent(event: string, details?: any) {
    // Log locally
    console.warn(`🔒 SECURITY: ${event}`, details);
    
    // Send to Sentry as warning
    Sentry.captureMessage(`SECURITY: ${event}`, "warning");
    Sentry.setContext("security", details || {});
  }

  error(message: string, error: any, context?: any) {
    console.error(`❌ ERROR: ${message}`, { error, context });
    
    // Send to Sentry as error
    Sentry.captureException(error, {
      contexts: { custom: context || {} },
      tags: { component: "api", type: "error" },
    });
  }

  authFailure(event: string, userId?: string, ip?: string) {
    const details = { event, userId, ip };
    console.log(`🔐 AUTH FAILURE: ${event}`, details);
    
    Sentry.captureMessage(`AUTH_FAILURE: ${event}`, "warning");
    Sentry.setUser({ id: userId || "unknown", ip_address: ip });
  }
}

export const logger = new Logger();
```

**Update API Handlers:**
```typescript
// app/api/auth/login/route.ts
import { authLimiter } from "@/lib/rate-limit-redis";
import { logger } from "@/lib/logger";

export async function POST(request: NextRequest) {
  const ip = request.ip || "unknown";
  
  try {
    // Check brute force
    const { success } = await bruteforceLimiter.limit(`login:${ip}`);
    if (!success) {
      logger.authFailure("Brute force detected", undefined, ip);
      return NextResponse.json(
        { error: "Too many login attempts" },
        { status: 429 }
      );
    }

    const body = await request.json();
    email = body.email?.toLowerCase().trim();

    // Attempt authentication
    // ... authentication logic ...

    if (!authSuccess) {
      // Log failed attempt and increment counter
      logger.authFailure("Failed login attempt", email, ip);
      // Reset brute force counter on success
    } else {
      logger.log(`User login successful: ${email}`);
      // Reset counter
    }
  } catch (error) {
    logger.error("Login handler error", error, { ip });
    throw error;
  }
}
```

**Environment Variables:**
```env
NEXT_PUBLIC_SENTRY_DSN=https://...@sentry.io/...
SENTRY_DSN=https://...@sentry.io/...
SENTRY_AUTH_TOKEN=...
```

---

### 3. Dependency Vulnerability Scanning

**Install Dependency Check Tools:**
```bash
npm install --save-dev snyk npm-check-updates
# Configure in GitHub Actions / CI/CD
```

**Create `.github/workflows/security.yml`:**
```yaml
name: Security Checks

on:
  push:
    branches: [main, develop]
  pull_request:
    branches: [main, develop]

jobs:
  npm-audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with:
          node-version: "18"
      - run: npm install
      - run: npm audit --audit-level=moderate
        continue-on-error: true
      - name: Generate audit report
        run: npm audit --json > audit-report.json
      - uses: actions/upload-artifact@v3
        with:
          name: audit-report
          path: audit-report.json

  snyk:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: snyk/actions/setup@master
      - run: snyk auth ${{ secrets.SNYK_TOKEN }}
      - run: snyk test
        continue-on-error: true
```

**Regular Scanning:**
```bash
# Weekly scan for vulnerabilities
npm audit fix --force   # Auto-fix minor/patch versions
npm update              # Update to latest versions compatible with package.json
```

---

## 🎯 Phase 2 Implementations

### 4. CAPTCHA Protection

**Install reCAPTCHA v3:**
```bash
npm install next-recaptcha
```

**Create `app/components/auth/recaptcha-wrapper.tsx`:**
```typescript
"use client";

import { GoogleReCaptchaProvider } from "next-recaptcha";

export function RecaptchaWrapper({ children }: { children: React.ReactNode }) {
  return (
    <GoogleReCaptchaProvider reCaptchaKey={process.env.NEXT_PUBLIC_RECAPTCHA_KEY}>
      {children}
    </GoogleReCaptchaProvider>
  );
}
```

**Update Login Form:**
```typescript
"use client";

import { useGoogleReCaptcha } from "next-recaptcha";

export function LoginForm() {
  const { executeRecaptcha } = useGoogleReCaptcha();
  const [isLoading, setIsLoading] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsLoading(true);

    try {
      // Execute reCAPTCHA
      const token = await executeRecaptcha("login");

      // Send to backend with token
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: form.email,
          password: form.password,
          recaptchaToken: token, // Include token
        }),
      });

      // ... handle response ...
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      {/* form fields */}
    </form>
  );
}
```

**Backend Verification:**
```typescript
// app/api/auth/login/route.ts

async function verifyRecaptcha(token: string): Promise<boolean> {
  const response = await fetch("https://www.google.com/recaptcha/api/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `secret=${process.env.RECAPTCHA_SECRET_KEY}&response=${token}`,
  });

  const data = await response.json();
  
  // Score ranges from 0.0 to 1.0
  // 1.0 is very likely a legitimate interaction
  // 0.0 is very likely a bot
  const threshold = 0.5;
  
  if (!data.success || data.score < threshold) {
    logger.securityEvent("CAPTCHA failed", {
      score: data.score,
      action: data.action,
    });
    return false;
  }

  return true;
}

export async function POST(request: NextRequest) {
  const body = await request.json();
  const { email, password, recaptchaToken } = body;

  // Verify CAPTCHA first
  const captchaValid = await verifyRecaptcha(recaptchaToken);
  if (!captchaValid) {
    return NextResponse.json(
      { error: "CAPTCHA verification failed" },
      { status: 400 }
    );
  }

  // Continue with login...
}
```

**Environment Variables:**
```env
NEXT_PUBLIC_RECAPTCHA_KEY=...
RECAPTCHA_SECRET_KEY=...
```

---

### 5. Audit Logging

**Create `lib/audit-logger.ts`:**
```typescript
import { createClient } from "./supabase/server";

interface AuditLog {
  user_id: string;
  action: "CREATE" | "UPDATE" | "DELETE";
  resource_type: "resource" | "assignment" | "feedback" | "lost_item";
  resource_id: string;
  changes: Record<string, any>;
  ip_address: string;
  user_agent: string;
  timestamp: string;
}

export async function logAudit(
  userId: string,
  action: AuditLog["action"],
  resourceType: AuditLog["resource_type"],
  resourceId: string,
  changes: Record<string, any>,
  request?: NextRequest
) {
  const supabase = createClient();
  
  const auditLog: AuditLog = {
    user_id: userId,
    action,
    resource_type: resourceType,
    resource_id: resourceId,
    changes,
    ip_address: request?.ip || "unknown",
    user_agent: request?.headers.get("user-agent") || "unknown",
    timestamp: new Date().toISOString(),
  };

  try {
    const { error } = await supabase
      .from("audit_logs")
      .insert([auditLog]);

    if (error) {
      logger.error("Failed to log audit", error);
    }
  } catch (error) {
    logger.error("Audit logging error", error);
    // Continue - don't let audit failure break the main operation
  }
}
```

**Create Audit Log Table:**
```sql
CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id),
  action TEXT NOT NULL CHECK (action IN ('CREATE', 'UPDATE', 'DELETE')),
  resource_type TEXT NOT NULL CHECK (resource_type IN ('resource', 'assignment', 'feedback', 'lost_item')),
  resource_id UUID NOT NULL,
  changes JSONB NOT NULL,
  ip_address INET,
  user_agent TEXT,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- RLS: Only admins can view audit logs
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Only admins can view audit logs" ON audit_logs
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'moderator')
    )
  );

-- Indexes for performance
CREATE INDEX idx_audit_user_id ON audit_logs(user_id);
CREATE INDEX idx_audit_resource ON audit_logs(resource_type, resource_id);
CREATE INDEX idx_audit_timestamp ON audit_logs(timestamp DESC);
```

**Use in API Routes:**
```typescript
// app/api/resources/route.ts (CREATE)
export async function POST(request: NextRequest) {
  return withAuth(async (userId, supabase) => {
    const body = await request.json();
    
    // Create resource
    const { data, error } = await supabase
      .from("resources")
      .insert([{ ...body, uploaded_by: userId }])
      .select()
      .single();

    if (!error && data) {
      // Log the action
      await logAudit(
        userId,
        "CREATE",
        "resource",
        data.id,
        body,
        request
      );
    }

    return { data };
  });
}

// app/api/resources/[id]/route.ts (UPDATE)
export async function PUT(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  return withAuth(async (userId, supabase) => {
    const body = await request.json();
    
    // Verify ownership
    await verifyResourceOwnership(supabase, userId, params.id);
    
    // Get old values for comparison
    const { data: oldData } = await supabase
      .from("resources")
      .select("*")
      .eq("id", params.id)
      .single();

    // Update resource
    const { data, error } = await supabase
      .from("resources")
      .update(body)
      .eq("id", params.id)
      .select()
      .single();

    if (!error && data) {
      // Calculate changes
      const changes = {};
      Object.keys(body).forEach((key) => {
        if (oldData[key] !== body[key]) {
          changes[key] = {
            old: oldData[key],
            new: body[key],
          };
        }
      });

      // Log the action
      await logAudit(
        userId,
        "UPDATE",
        "resource",
        params.id,
        changes,
        request
      );
    }

    return { data };
  });
}
```

---

## 📊 Monitoring Dashboard Setup

**Create `app/api/admin/security-metrics/route.ts`:**
```typescript
import { verifyAdminRole } from "@/lib/authorization";
import * as Sentry from "@sentry/nextjs";

export async function GET(request: NextRequest) {
  return withAuth(async (userId, supabase) => {
    await verifyAdminRole(supabase, userId);

    // Get metrics from Sentry
    const events = await Sentry.captureEvent({
      // Query Sentry for security events
    });

    // Get audit logs
    const { data: auditLogs } = await supabase
      .from("audit_logs")
      .select("*")
      .order("timestamp", { ascending: false })
      .limit(100);

    // Get rate limit stats from Redis (if available)
    // const rateLimitStats = await redis.get("rate_limit:stats");

    return {
      securityEvents: events.length,
      recentAuditLogs: auditLogs,
      timestamp: new Date().toISOString(),
    };
  });
}
```

---

## ✅ Implementation Checklist

**Phase 1 (Week 1) - CRITICAL:**
- [ ] Install and configure Redis rate limiting
- [ ] Replace in-memory rate limiter with Redis
- [ ] Set up Sentry account and DSN
- [ ] Integrate Sentry in frontend and backend
- [ ] Test error tracking with test events
- [ ] Run `npm audit` and fix high/critical issues
- [ ] Set up automatic dependency updates (Dependabot)

**Phase 2 (Week 2-3) - IMPORTANT:**
- [ ] Install reCAPTCHA v3
- [ ] Add CAPTCHA to login/signup forms
- [ ] Configure reCAPTCHA backend verification
- [ ] Create audit_logs table in Supabase
- [ ] Integrate audit logging in API handlers
- [ ] Set up monitoring dashboard
- [ ] Configure Sentry alerts for security events

**Phase 3 (Month 2) - NICE TO HAVE:**
- [ ] Add device fingerprinting library
- [ ] Implement unusual login detection
- [ ] Create security alerts dashboard
- [ ] Set up automated penetration testing
- [ ] Review and harden CSP headers

---

## 🎓 Resources

- [Upstash Rate Limiting Docs](https://upstash.com/docs/redis/features/ratelimiting)
- [Sentry Next.js Integration](https://docs.sentry.io/platforms/javascript/guides/nextjs/)
- [Google reCAPTCHA v3](https://developers.google.com/recaptcha/docs/v3)
- [OWASP Security Headers](https://owasp.org/www-project-secure-headers/)
