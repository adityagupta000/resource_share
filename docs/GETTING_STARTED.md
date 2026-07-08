# Getting Started

> Complete installation and setup guide for CampusConnect

## Prerequisites

Before you begin, ensure you have the following installed on your system:

### Required

- **Node.js 20 LTS** or higher

  ```bash
  node --version  # Should show v20.x.x or higher
  ```

  [Download Node.js](https://nodejs.org/)

- **npm 10+** (comes with Node.js)

  ```bash
  npm --version  # Should show 10.x.x or higher
  ```

- **Git** for version control
  ```bash
  git --version
  ```
  [Download Git](https://git-scm.com/)

### Optional (for Docker deployment)

- **Docker Desktop** (Windows/Mac) or Docker Engine (Linux)

  ```bash
  docker --version
  ```

  [Download Docker](https://www.docker.com/)

- **Docker Compose** (included with Docker Desktop)
  ```bash
  docker-compose --version
  ```

---

## Installation

### Option 1: Local Development (Recommended for development)

#### Step 1: Clone the Repository

```bash
# Clone via HTTPS
git clone https://github.com/yourusername/campus-connect.git

# OR clone via SSH
git clone git@github.com:yourusername/campus-connect.git

# Navigate to project directory
cd campus-connect
```

#### Step 2: Install Dependencies

```bash
npm install
```

This will install all production and development dependencies (~500MB).

**Expected output:**

```
added 1234 packages in 45s
```

#### Step 3: Set Up Environment Variables

```bash
# Windows PowerShell
Copy-Item .env.example .env.local

# Linux/macOS
cp .env.example .env.local
```

Edit `.env.local` with required variables:

```env
# Application
APP_URL=http://localhost:3000
NODE_ENV=development

# Database
DATABASE_URL=postgresql://user:password@localhost:5432/campus

# JWT (generate secure random strings)
JWT_SECRET=your-secure-jwt-secret-here
JWT_EXPIRY=30d

# CSRF Protection
CSRF_SECRET=your-secure-csrf-secret-here

# Email (for password reset)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=noreply@example.com
SMTP_PASS=your-app-password
SMTP_FROM=CampusConnect <noreply@example.com>

# Optional: Cron job secret for cleanup
CRON_SECRET=your-cron-secret-here
```

**Important Configuration Notes:**

- **APP_URL**: Must be set correctly for email links (password reset, confirmations)
  - Development: `http://localhost:3000`
  - Production: `https://your-domain.com`
- **JWT_SECRET**: Generate with `openssl rand -base64 32`
- **CSRF_SECRET**: Generate with `openssl rand -base64 32`
- **SMTP\_\***: Required for password reset emails to work

**Where to get Supabase credentials:**

1. Go to [supabase.com](https://supabase.com) and create an account
2. Create a new project
3. Go to **Settings** → **API**
4. Copy **URL** (Project URL)
5. Copy **anon/public** key

#### Step 4: Set Up Database

Run the SQL scripts in order from the `scripts/` folder in your Supabase SQL Editor:

1. **`001_create_profiles.sql`** - User profiles table + auth trigger
2. **`002_create_resources.sql`** - Study materials table
3. **`003_create_assignments.sql`** - Assignment tracker
4. **`006_create_feedback.sql`** - Feedback system
5. **`007_create_lost_and_found_tables.sql`** - Lost & found (3 tables)
6. **`008_add_performance_indexes.sql`** - Performance indexes

**How to run SQL scripts:**

1. Open Supabase Dashboard
2. Go to **SQL Editor**
3. Click **New Query**
4. Copy-paste script content
5. Click **Run**
6. Verify "Success" message
7. Repeat for each script

#### Step 5: Start Development Server

```bash
npm run dev
```

**Expected output:**

```
   Next.js 16.0.0
  - Local:        http://localhost:3000
  - Ready in 2.5s
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

### Option 2: Docker Deployment (Recommended for production)

#### Quick Start with PowerShell (Windows)

```powershell
# 1. Setup environment
Copy-Item .env.example .env.local
# Edit .env.local with your credentials

# 2. Build and start
.\docker.ps1 build
.\docker.ps1 start

# 3. Check status
.\docker.ps1 health

# 4. View logs
.\docker.ps1 logs
```

#### Docker Compose (Linux/macOS)

```bash
# 1. Setup environment
cp .env.example .env.local
# Edit .env.local with your credentials

# 2. Start production container
docker-compose up -d

# 3. Check status
docker-compose ps

# 4. View logs
docker-compose logs -f

# 5. Stop container
docker-compose down
```

**Container startup time:** ~5 seconds  
**Health check:** Available at `http://localhost:3000/api/health`

---

## Project Structure

```
campus-connect/
 app/                          # Next.js app router
    (dashboard)/              # Authenticated routes
       dashboard/            # Main dashboard
       resources/            # Study materials
       assignments/          # Task tracker
       lost-and-found/       # Lost items
       feedback/             # Bug reports
       admin/                # Admin panel
       profile/              # User profile
    api/                      # API routes
       resources/            # Resource endpoints
       assignments/          # Assignment endpoints
       lost-items/           # Lost & found endpoints
       feedback/             # Feedback endpoints
    auth/                     # Auth pages (login, signup)
 components/                   # React components
    ui/                       # shadcn/ui primitives
    dashboard/                # Dashboard components
    resources/                # Resource components
    assignments/              # Assignment components
    lost-and-found/           # Lost & found components
 lib/                          # Utility libraries
    supabase/                 # Supabase clients
    cache.ts                  # Caching utilities
    authorization.ts          # RBAC helpers
    validation.ts             # Zod schemas
    sanitize.ts               # Input sanitization
 tests/                        # Test files (454 tests)
    api/                      # API tests
    components/               # Component tests
    e2e/                      # End-to-end tests
    security/                 # Security tests
 scripts/                      # SQL migration scripts
 docs/                         # Documentation
 public/                       # Static assets
 .env.local                    # Environment variables (create this)
 .env.example                  # Environment template
 next.config.mjs               # Next.js configuration
 tailwind.config.js            # Tailwind configuration
 tsconfig.json                 # TypeScript configuration
 jest.config.js                # Jest configuration
 playwright.config.ts          # Playwright configuration
 docker-compose.yml            # Production Docker
 docker-compose.dev.yml        # Development Docker
 Dockerfile                    # Production image
 package.json                  # Dependencies
```

---

## Development Workflow

### Running the Application

```bash
# Start development server (hot reload enabled)
npm run dev

# Build production bundle
npm run build

# Start production server
npm start

# Lint code
npm run lint
```

### Running Tests

```bash
# Run all tests
npm test

# Run with coverage
npm run test:coverage

# Run specific test category
npm test -- tests/api           # API tests
npm test -- tests/security      # Security tests
npm test -- tests/smoke         # Smoke tests

# Run E2E tests (Playwright)
npm run test:e2e

# Run E2E tests in UI mode
npm run test:e2e:ui
```

### Code Quality

```bash
# Run ESLint
npm run lint

# Auto-fix linting issues
npm run lint:fix

# Type check
npx tsc --noEmit
```

---

## Common Development Tasks

### Creating a New Page

1. Create route folder in `app/(dashboard)/`

   ```
   app/(dashboard)/new-feature/page.tsx
   ```

2. Create Server Component

   ```typescript
   import { createClient } from "@/lib/supabase/server";

   export default async function NewFeaturePage() {
     const supabase = createClient();
     const { data: { user } } = await supabase.auth.getUser();

     if (!user) redirect("/auth/login");

     return <div>New Feature</div>;
   }
   ```

3. Update sidebar navigation (`components/dashboard/Sidebar.tsx`)

### Creating an API Endpoint

1. Create route file in `app/api/`

   ```
   app/api/new-endpoint/route.ts
   ```

2. Implement with security

   ```typescript
   import { withAuth, withRateLimit } from "@/lib/api-utils";
   import { NextRequest, NextResponse } from "next/server";

   export async function GET(request: NextRequest) {
     const rateLimitResult = await withRateLimit(request, "new-endpoint", 100);
     if (!rateLimitResult.success) return rateLimitResult.response!;

     return withAuth(async (userId, supabase) => {
       // Your logic here
       return NextResponse.json({ success: true });
     });
   }
   ```

### Adding a Database Table

1. Create SQL script in `scripts/`

   ```sql
   -- scripts/009_new_table.sql
   CREATE TABLE new_table (
     id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
     user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
     created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
   );

   -- Enable RLS
   ALTER TABLE new_table ENABLE ROW LEVEL SECURITY;

   -- Create RLS policies
   CREATE POLICY "Users can view own records"
     ON new_table FOR SELECT
     USING (auth.uid() = user_id);
   ```

2. Run script in Supabase SQL Editor

3. Create TypeScript type in `lib/types.ts`
   ```typescript
   export interface NewTable {
     id: string;
     user_id: string;
     created_at: string;
   }
   ```

### Adding a New Component

1. Create component file

   ```
   components/new-feature/NewComponent.tsx
   ```

2. Implement component

   ```typescript
   "use client"; // If interactive

   export function NewComponent() {
     return <div>Component content</div>;
   }
   ```

3. Export from index (optional)
   ```typescript
   // components/new-feature/index.ts
   export { NewComponent } from "./NewComponent";
   ```

---

## Configuration

### Environment Variables

**Required:**

- `NEXT_PUBLIC_SUPABASE_URL` - Your Supabase project URL
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` - Supabase anonymous key
- `NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL` - Auth redirect URL

**Optional (Production):**

- `SENTRY_DSN` - Error tracking
- `ANALYTICS_ID` - Analytics identifier
- `REDIS_URL` - Rate limiting (recommended)

### Next.js Configuration

Key settings in `next.config.mjs`:

```javascript
export default {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co", // Supabase storage
      },
    ],
  },
  // ... other settings
};
```

### Tailwind Configuration

Custom theme in `tailwind.config.js`:

```javascript
module.exports = {
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        // Custom color palette
      },
    },
  },
};
```

---

## Troubleshooting

### Common Issues

#### Issue: "Module not found" errors

**Solution:**

```bash
# Clear node_modules and reinstall
rm -rf node_modules package-lock.json
npm install
```

#### Issue: Database connection fails

**Solution:**

1. Verify `.env.local` has correct Supabase URL
2. Check Supabase project status at dashboard
3. Verify network connectivity
4. Check firewall settings

#### Issue: Port 3000 already in use

**Solution (Windows):**

```powershell
netstat -ano | findstr :3000
taskkill /PID <PID> /F
```

**Solution (Linux/macOS):**

```bash
lsof -ti:3000 | xargs kill -9
```

#### Issue: Build fails with TypeScript errors

**Solution:**

```bash
# Check for type errors
npx tsc --noEmit

# If needed, temporarily disable strict mode in tsconfig.json
{
  "compilerOptions": {
    "strict": false
  }
}
```

#### Issue: Docker container won't start

**Solution:**

```bash
# Check Docker daemon
docker ps

# View container logs
docker-compose logs campusconnect-app

# Rebuild image
docker-compose build --no-cache
docker-compose up -d
```

### Getting Help

- **Documentation:** Check `/docs` folder for detailed guides
- **GitHub Issues:** [Create an issue](https://github.com/yourusername/campus-connect/issues)
- **Discord Community:** [Join our Discord](#) (if available)
- **Stack Overflow:** Tag questions with `campusconnect`

---

## Next Steps

After successful installation:

1. **Explore the Dashboard**
   - Sign up for an account
   - Upload a test resource
   - Create an assignment
   - Try the lost & found feature

2. **Read the Documentation**
   - [Project Overview](PROJECT_OVERVIEW.md) - Understand features
   - [Architecture](ARCHITECTURE.md) - Learn system design
   - [API Documentation](API_DOCUMENTATION.md) - Explore APIs
   - [Security Features](SECURITY_FEATURES.md) - Security practices

3. **Run the Tests**

   ```bash
   npm test
   npm run test:e2e
   ```

4. **Customize the Application**
   - Update branding in `app/layout.tsx`
   - Modify color scheme in `tailwind.config.js`
   - Add custom features

5. **Deploy to Production**
   - [Docker Setup Guide](DOCKER_SETUP.md)
   - Configure production environment
   - Set up continuous deployment

---

## Development Tools

### Recommended VS Code Extensions

- **ESLint** - Code linting
- **Prettier** - Code formatting
- **Tailwind CSS IntelliSense** - Tailwind autocomplete
- **TypeScript Vue Plugin (Volar)** - Better TypeScript support
- **REST Client** - Test API endpoints
- **GitLens** - Git integration

### Recommended Browser Extensions

- **React Developer Tools** - Inspect React components
- **Redux DevTools** - (If using Redux)
- **Supabase DevTools** - Debug Supabase queries

---

## Performance Tips

1. **Use caching for expensive queries**

   ```typescript
   import { getCachedResources } from "@/lib/cache";
   const resources = await getCachedResources(supabase, filters);
   ```

2. **Optimize images**

   ```tsx
   import Image from "next/image";
   <Image src="/image.jpg" width={300} height={200} alt="..." />;
   ```

3. **Code split heavy components**

   ```typescript
   const HeavyComponent = dynamic(() => import("@/components/Heavy"));
   ```

4. **Use Suspense for deferred content**
   ```tsx
   <Suspense fallback={<Skeleton />}>
     <AsyncComponent />
   </Suspense>
   ```

---

## Related Documentation

- [Project Overview](PROJECT_OVERVIEW.md) - Platform capabilities
- [Architecture](ARCHITECTURE.md) - System design
- [Technology Stack](TECHNOLOGY_STACK.md) - All technologies used
- [Docker Setup](DOCKER_SETUP.md) - Container deployment
- [Testing Framework](TESTING_FRAMEWORK.md) - Testing guide
- [API Documentation](API_DOCUMENTATION.md) - API reference
- [Security Features](SECURITY_FEATURES.md) - Security practices
- [Load Testing & Performance](LOAD_TESTING_PERFORMANCE.md) - Performance guide

---

**Last Updated:** February 19, 2026  
**Version:** 2.0.0  
**Support:** [GitHub Issues](https://github.com/yourusername/campus-connect/issues)
