# Technology Stack

> Comprehensive overview of all technologies, frameworks, and tools used in CampusConnect

## Frontend Technologies

### Core Framework

**React 19** - Latest React version with concurrent features

- Server Components for zero-bundle server-side rendering
- Client Components for interactivity
- Streaming SSR for faster page loads
- `use()` hook for data fetching
- Automatic batching for better performance

**Next.js 16** - Production-grade React framework

- App Router for nested layouts
- Server Actions for mutations
- Built-in API routes
- Automatic code splitting
- Image optimization
- Font optimization (`next/font`)

**TypeScript 5.x** - Type-safe JavaScript

- Strict mode enabled
- Path aliases (`@/*`)
- Type inference
- Generics for reusable code
- Interface-based design

### Styling & UI

**Tailwind CSS v4** - Utility-first CSS framework

- JIT compiler for faster builds
- Custom design system
- Responsive design utilities
- Dark mode support
- Animation utilities

**shad cn/ui** - Accessible component library

- Built on Radix UI primitives
- Customizable with Tailwind
- Fully accessible (ARIA compliant)
- Type-safe with TypeScript
- 40+ components included

**Lucide React** - Icon library

- 1000+ icons
- Tree-shakeable
- Customizable size/color
- Consistent design language

### Forms & Validation

**Zod** - TypeScript-first schema validation

- Runtime type checking
- Schema composition
- Error messages
- Refinements for custom validation
- Integration with React Hook Form

**React Hook Form** - Form state management (optional)

- Minimal re-renders
- Uncontrolled components
- Built-in validation
- Easy integration with Zod

---

## Backend Technologies

### Core Platform

**Next.js API Routes** - Server-side API endpoints

- File-system based routing
- Edge runtime support
- Middleware support
- Streaming responses
- Built-in CORS handling

**Node.js 20 LTS** - JavaScript runtime

- Latest performance improvements
- Security patches
- ES modules support
- Built-in test runner

### Authentication & Database

**Supabase** - Backend-as-a-Service platform

- PostgreSQL database (version 15)
- Row Level Security (RLS)
- Real-time subscriptions (optional)
- File storage
- JWT-based authentication
- Email/password auth
- OAuth providers ready

**PostgreSQL 15** - Relational database

- ACID compliance
- JSONB support
- Full-text search
- Triggers and functions
- Connection pooling

### Security Libraries

**Argon2** - Password hashing

- Memory-hard algorithm
- 64MB memory, 3 iterations
- Protection against GPU attacks
- Industry-standard security

**crypto** (Node.js built-in) - Cryptographic functions

- Random token generation
- CSRF token creation
- Hashing utilities

---

## Development Tools

### Code Quality

**ESLint** - Linting and code quality

- Next.js recommended rules
- TypeScript-specific rules
- React hooks rules
- Custom rules for patterns

**Prettier** - Code formatting

- Consistent code style
- Auto-formatting on save
- Integration with ESLint

**TypeScript** - Static type checking

- Compile-time error detection
- IntelliSense support
- Refactoring safety

### Testing Framework

**Jest 29** - Unit testing framework

- Zero-config setup
- Parallel test execution
- Code coverage reports
- Snapshot testing
- Mocking utilities

**Testing Library** - Component testing

- `@testing-library/react`
- `@testing-library/jest-dom`
- User-centric testing API
- Accessibility testing

**Playwright** - End-to-end testing

- Cross-browser testing (Chromium, Firefox, WebKit)
- Parallel execution
- Auto-wait for elements
- Screenshots and videos
- Trace viewer for debugging

---

## Infrastructure & Deployment

### Containerization

**Docker** - Container platform

- Multi-stage builds
- Layer caching
- Health checks
- Resource limits

**Docker Compose** - Multi-container orchestration

- Service definitions
- Network management
- Volume management
- Environment configuration

### Base Images

**Node.js 20 Alpine** - Lightweight Linux distribution

- 15MB base image
- Security-focused
- Production-ready
- Package manager (apk)

### Process Management

**Tini** - Init system for containers

- Proper signal handling
- Zombie process reaping
- Clean shutdowns

---

## Performance & Monitoring

### Caching

**Next.js unstable_cache** - Server-side caching

- Tag-based invalidation
- Configurable TTL
- Request deduplication

**React Cache** - Component-level caching

- Automatic cache busting
- Suspense integration

### Monitoring

**Web Vitals** - Performance metrics

- Largest Contentful Paint (LCP)
- First Input Delay (FID)
- Cumulative Layout Shift (CLS)
- Interaction to Next Paint (INP)

**Custom Analytics** - Application insights

- API response times
- Error tracking
- User engagement metrics

---

## Build Tools

**SWC** - Super-fast TypeScript/JavaScript compiler

- 20x faster than Babel
- Built into Next.js
- Minification
- Dead code elimination

**Turbopack** - Build tool (Next.js 16)

- Incremental bundling
- Faster than Webpack
- HMR (Hot Module Replacement)

**PostCSS** - CSS transformation

- Autoprefixer for browser compatibility
- CSS nesting and variables
- Tailwind CSS processing

---

## API & Data Fetching

**Supabase JS Client** - Database client

- PostgREST API wrapper
- Real-time subscriptions
- Storage client
- Auth client

**Fetch API** (Browser/Node built-in)

- Standard HTTP client
- Polyfilled for older browsers

---

## Utility Libraries

**clsx** - Conditional className utility

- Type-safe className composition
- Small bundle size (228B)

**tailwind-merge** - Tailwind className merger

- Resolves conflicting Tailwind classes
- Keeps last defined class

**date-fns** (optional) - Date manipulation

- Modular functions
- Immutable operations
- Locale support

**zod** - Runtime validation

- Schema validation
- Type inference
- Error handling

---

## Development Environment

### Package Manager

**npm** - Node package manager

- Lock file for reproducible installs
- Scripts for automation
- Dependency management

### Version Control

**Git** - Source control

- Feature branches
- Commit messages
- GitHub repository

---

## Production Stack Summary

```

         Client (Browser)                
  React 19 + Next.js 16 + TypeScript     
  Tailwind CSS v4 + shadcn/ui            
  Zod validation + Lucide icons          

                

      Next.js Server (Node.js 20)        
  API Routes + Server Components         
  Middleware (Auth + CSRF + Rate Limit)  
  Argon2id hashing + JWT verification    

                

       Supabase PostgreSQL 15            
  Row Level Security + Triggers          
  Connection pooling + Backups           
  15+ indexes for performance            

                

     Supabase Storage + Auth             
  File storage + JWT tokens              
  Presigned URLs + Email auth            

```

---

## Dependencies Overview

### Production Dependencies

```json
{
  "@radix-ui/react-*": "UI component primitives",
  "@supabase/ssr": "Supabase server-side client",
  "@supabase/supabase-js": "Supabase JavaScript client",
  "argon2": "Password hashing library",
  "class-variance-authority": "CVA for component variants",
  "clsx": "Conditional className utility",
  "lucide-react": "Icon library",
  "next": "16.x - React framework",
  "react": "19.x - UI library",
  "react-dom": "19.x - React DOM renderer",
  "tailwind-merge": "Tailwind class merger",
  "tailwindcss": "4.x - CSS framework",
  "zod": "Type-safe schema validation"
}
```

### Development Dependencies

```json
{
  "@playwright/test": "E2E testing framework",
  "@testing-library/jest-dom": "Custom Jest matchers",
  "@testing-library/react": "React testing utilities",
  "@types/jest": "TypeScript types for Jest",
  "@types/node": "TypeScript types for Node.js",
  "@types/react": "TypeScript types for React",
  "eslint": "Linting tool",
  "eslint-config-next": "Next.js ESLint config",
  "jest": "Testing framework",
  "jest-environment-jsdom": "JSDOM test environment",
  "prettier": "Code formatter",
  "typescript": "TypeScript compiler",
  "ts-jest": "TypeScript preprocessor for Jest"
}
```

---

## Browser Compatibility

### Supported Browsers

| Browser | Minimum Version |
| ------- | --------------- |
| Chrome  | 90+             |
| Firefox | 88+             |
| Safari  | 14+             |
| Edge    | 90+             |
| Opera   | 76+             |

### Feature Support

 ES2020 features (optional chaining, nullish coalescing)  
 CSS Grid and Flexbox  
 Service Workers (optional PWA)  
 Local Storage and Session Storage  
 Fetch API  
 WebSockets (for Supabase Realtime)

---

## Performance Characteristics

### Bundle Size

| Asset Type             | Size (gzipped) |
| ---------------------- | -------------- |
| JavaScript (Initial)   | ~120KB         |
| JavaScript (Total)     | ~250KB         |
| CSS                    | ~15KB          |
| Fonts (WOFF2)          | ~30KB          |
| **Total (First Load)** | **~200KB**     |

### Runtime Performance

| Metric                   | Target | Actual |
| ------------------------ | ------ | ------ |
| Time to Interactive      | <3s    | ~2.5s  |
| First Contentful Paint   | <1.5s  | ~1.2s  |
| Largest Contentful Paint | <2.5s  | ~2.0s  |
| Cumulative Layout Shift  | <0.1   | ~0.05  |

---

## Technology Selection Rationale

### Why Next.js 16?

 Built-in API routes (no separate backend needed)  
 Server Components for zero-bundle data fetching  
 Automatic code splitting and optimization  
 Image and font optimization out of the box  
 Deployment flexibility (Vercel, Docker, VPS)  
 Large ecosystem and community

### Why Supabase?

 PostgreSQL with Row Level Security (RLS)  
 Automatic API generation via PostgREST  
 Built-in authentication and storage  
 Real-time capabilities (optional)  
 Self-hosting option available  
 Generous free tier

### Why Tailwind CSS v4?

 Utility-first reduces CSS bundle size  
 No naming conflicts  
 Fast development iteration  
 Excellent Dark mode support  
 Customizable design system  
 Works seamlessly with shadcn/ui

### Why Docker?

 Consistent environments (dev, staging, prod)  
 Easy deployment and scaling  
 Resource isolation and limits  
 Portable across cloud providers  
 Fast startup times (<5s)  
 Small image size (~150-200MB)

---

## Upgrade Path

### Planned Upgrades

**Short-term:**

- Migrate rate limiting to Redis (from in-memory)
- Add Sentry for error tracking
- Implement OpenTelemetry for observability

**Medium-term:**

- Add GraphQL layer (if needed)
- Migrate to Turbopack (when stable)
- Add PWA capabilities

**Long-term:**

- Explore edge deployment (Cloudflare Workers)
- Implement micro-frontends (if scaling needed)
- Consider server-side Swift/Rust for performance-critical APIs

---

## Related Documentation

- [Architecture](ARCHITECTURE.md) - System design and structure
- [Docker Setup](DOCKER_SETUP.md) - Container deployment
- [Getting Started](GETTING_STARTED.md) - Installation guide
- [Testing Framework](TESTING_FRAMEWORK.md) - Testing tools

---

**Last Updated:** February 19, 2026  
**Version:** 2.0.0
