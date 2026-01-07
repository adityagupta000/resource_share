# CampusConnect Platform - Complete Project Documentation

## 1. PROJECT OVERVIEW

### 1.1 Executive Summary
CampusConnect is a centralized campus management platform designed for college students to share resources, track assignments, manage lost & found items, and connect with peers. The platform is built to handle 10,000+ concurrent users with sub-200ms latency using enterprise-grade caching, security, and database optimization.

### 1.2 Project Objectives
- **Resource Sharing**: Semester-based study material distribution with ratings
- **Assignment Tracking**: Deadline management and priority-based task tracking
- **Lost & Found**: Campus item recovery with messaging system
- **Community Feedback**: Bug reporting and feature request management
- **Admin Panel**: Full CRUD operations and user management
- **Performance**: <200ms response times with Argon2id password encryption

## 2. CORE FEATURES

### 2.1 Resource Management
- **Browse & Filter**: Search by semester, branch, subject, category (notes, PYQ, books, assignments)
- **Upload**: File upload to Supabase Storage (50MB limit) with metadata
- **Preview**: View resource details before download
- **Ratings & Reviews**: 5-star rating system with user comments
- **View Tracking**: Real-time download and view count tracking

### 2.2 Assignment Tracker
- **Add/Edit/Delete**: Full CRUD for personal tasks
- **Priority Levels**: Low, Medium, High
- **Status Workflow**: Pending → In-Progress → Completed
- **Deadline Tracking**: Visual deadline warnings and overdue detection
- **Dashboard Widget**: Quick view of upcoming deadlines

### 2.3 Lost & Found System
- **Post Items**: Upload lost/found items with images and descriptions
- **Browse & Filter**: Search by status, category, location, date range
- **Item Details**: Full item information with photos
- **Messaging System**: Direct messaging between poster and finder
- **Claims**: Claim submission and status tracking
- **Auto-Expiry**: Items auto-remove after 60 days

### 2.4 Feedback & Reporting
- **Bug Reports**: Report platform issues with screenshots
- **Feature Requests**: Suggest new functionality
- **Content Reports**: Report inappropriate resources
- **Priority Levels**: Critical, High, Medium, Low
- **Admin Dashboard**: Review and manage all feedback

### 2.5 Admin Panel
- **User Management**: View, edit, delete users with role assignment
- **Resource Moderation**: Verify, suspend, or delete resources
- **Feedback Management**: Resolve reports and track issues
- **Stats Dashboard**: User growth, resource uploads, system health
- **Role-Based Access**: Admin-only features with RLS protection

## 3. AUTHENTICATION & SECURITY

### 3.1 Password Encryption
- **Algorithm**: Argon2id (memory: 64MB, iterations: 3, parallelism: 4)
- **Client-Side Pre-hashing**: Browser-based hashing before server transmission
- **Supabase Auth**: Additional server-side hashing with bcrypt
- **Session Management**: Secure HTTP-only cookies with 24-hour expiration
- **Token Refresh**: Automatic token refresh via middleware

### 3.2 Password Reset Flow
- **Forgot Password**: Users receive email with reset link
- **Validation**: Strong password requirements (8+ chars, uppercase, numbers, special chars)
- **Visual Strength Meter**: Real-time password strength indicator
- **Confirmation**: Password must be confirmed to prevent typos
- **Redirect**: Auto-redirect to login after successful reset

### 3.3 Authorization & Access Control
- **Role-Based Access**: Admin, Moderator, Student roles
- **Row Level Security (RLS)**: Database-level access control
- **Middleware Protection**: Route protection with automatic redirects
- **Protected Routes**: Dashboard, admin, profile pages require authentication

## 4. DATABASE SCHEMA

### 4.1 Tables Overview

#### profiles
```sql
- id (UUID) - Primary key, references auth.users
- name (TEXT) - User full name
- email (TEXT) - User email
- roll_number (TEXT) - Unique college roll number
- semester (INTEGER) - 1-8, college semester
- branch (TEXT) - Engineering branch/stream
- role (TEXT) - student, admin, moderator
- profile_picture (TEXT) - Avatar URL
- reputation_score (INTEGER) - Community reputation
- created_at (TIMESTAMP)
- last_login (TIMESTAMP)
```

#### resources
```sql
- id (UUID) - Primary key
- title (TEXT) - Resource title
- description (TEXT) - Detailed description
- category (TEXT) - notes, pyq, assignment, books
- subject (TEXT) - Subject name
- semester (INTEGER) - 1-8
- branch (TEXT) - Target branch
- file_url (TEXT) - Supabase Storage URL
- file_size (INTEGER) - File size in bytes
- file_type (TEXT) - PDF, DOCX, etc.
- uploaded_by (UUID) - Foreign key to profiles
- downloads (INTEGER) - Download count
- views (INTEGER) - View count
- average_rating (DECIMAL) - 0-5 star average
- tags (TEXT[]) - Search tags
- verified (BOOLEAN) - Admin verified status
- created_at (TIMESTAMP)
- updated_at (TIMESTAMP)
```

#### ratings
```sql
- id (UUID) - Primary key
- resource_id (UUID) - Foreign key to resources
- user_id (UUID) - Foreign key to profiles
- rating (INTEGER) - 1-5 stars
- comment (TEXT) - User review text
- created_at (TIMESTAMP)
- UNIQUE(resource_id, user_id) - One rating per user per resource
```

#### assignments
```sql
- id (UUID) - Primary key
- user_id (UUID) - Foreign key to profiles
- title (TEXT) - Assignment title
- subject (TEXT) - Subject name
- description (TEXT) - Task description
- due_date (TIMESTAMP) - Deadline
- priority (TEXT) - low, medium, high
- status (TEXT) - pending, in-progress, completed
- reminder_sent (BOOLEAN) - Email reminder sent
- created_at (TIMESTAMP)
- completed_at (TIMESTAMP)
```

#### feedback
```sql
- id (UUID) - Primary key
- user_id (UUID) - Foreign key to profiles
- type (TEXT) - bug, feature, report, other
- subject (TEXT) - Issue title
- description (TEXT) - Detailed description
- priority (TEXT) - low, medium, high, critical
- status (TEXT) - open, in-progress, resolved, closed
- resource_id (UUID) - Optional resource reference
- screenshot_url (TEXT) - Issue screenshot
- admin_notes (TEXT) - Admin response
- created_at (TIMESTAMP)
- updated_at (TIMESTAMP)
- resolved_at (TIMESTAMP)
```

#### lost_items
```sql
- id (UUID) - Primary key
- user_id (UUID) - Foreign key to profiles
- title (VARCHAR) - Item name
- description (TEXT) - Item details
- category (VARCHAR) - Category type
- location (VARCHAR) - Where item was lost
- item_image_url (TEXT) - Item photo
- status (VARCHAR) - lost, found, claimed
- date_lost (TIMESTAMP) - When item was lost
- reward_offered (VARCHAR) - Reward description
- created_at (TIMESTAMP)
- updated_at (TIMESTAMP)
```

#### claims
```sql
- id (UUID) - Primary key
- item_id (UUID) - Foreign key to lost_items
- claimer_id (UUID) - Foreign key to profiles
- claim_status (VARCHAR) - pending, approved, rejected
- claim_description (TEXT) - Why they claim to have it
- claimed_at (TIMESTAMP)
- resolved_at (TIMESTAMP)
```

#### item_messages
```sql
- id (UUID) - Primary key
- item_id (UUID) - Foreign key to lost_items
- sender_id (UUID) - Foreign key to profiles
- receiver_id (UUID) - Foreign key to profiles
- message_text (TEXT) - Message content
- is_read (BOOLEAN) - Read status
- sent_at (TIMESTAMP)
```

### 4.2 Performance Indexes
```sql
-- Resources Indexes
CREATE INDEX idx_resources_category ON resources(category);
CREATE INDEX idx_resources_semester ON resources(semester);
CREATE INDEX idx_resources_branch ON resources(branch);
CREATE INDEX idx_resources_subject ON resources(subject);
CREATE INDEX idx_resources_uploaded_by ON resources(uploaded_by);
CREATE INDEX idx_resources_created_at ON resources(created_at DESC);

-- Assignments Indexes
CREATE INDEX idx_assignments_user_id ON assignments(user_id);
CREATE INDEX idx_assignments_due_date ON assignments(due_date);
CREATE INDEX idx_assignments_status ON assignments(status);

-- Lost Items Indexes
CREATE INDEX idx_lost_items_status ON lost_items(status);
CREATE INDEX idx_lost_items_category ON lost_items(category);
CREATE INDEX idx_lost_items_user_id ON lost_items(user_id);
CREATE INDEX idx_lost_items_created_at ON lost_items(created_at DESC);

-- Feedback Indexes
CREATE INDEX idx_feedback_user_id ON feedback(user_id);
CREATE INDEX idx_feedback_status ON feedback(status);
CREATE INDEX idx_feedback_type ON feedback(type);
```

## 5. TECHNOLOGY STACK

### 5.1 Frontend
- **Framework**: Next.js 16 (App Router)
- **UI Library**: shadcn/ui with Tailwind CSS v4
- **State Management**: SWR for client-side data fetching
- **Theme**: Dark/Light toggle with persistent storage
- **Animations**: CSS animations, Tailwind transitions, scroll effects

### 5.2 Backend
- **Runtime**: Next.js Server Components & Route Handlers
- **Database**: Supabase PostgreSQL with RLS
- **Storage**: Supabase Storage for file uploads
- **Authentication**: Supabase Auth with Argon2id
- **Caching**: Next.js `unstable_cache` with revalidation

### 5.3 Security & Performance
- **Password Hashing**: Argon2id (client + server)
- **Rate Limiting**: In-memory with distributed cleanup
- **RLS Policies**: Row-level security on all tables
- **Query Optimization**: Indexed columns for O(log n) lookups
- **Connection Pooling**: Supabase connection management

## 6. PERFORMANCE SPECIFICATIONS

### 6.1 Caching Strategy
- **Read Queries**: 1-5 minute revalidation (unstable_cache)
- **Resource Lists**: 60 seconds cache
- **User Profile**: 5 minutes cache
- **Dashboard Stats**: 2 minutes cache
- **Cache Tags**: Smart invalidation on data mutations

### 6.2 Response Times
- **Average Response Time**: <100ms
- **P99 Response Time**: <500ms
- **Database Queries**: O(log n) with indexes
- **File Uploads**: Parallel to Supabase Storage
- **Concurrent Users**: Supports 10,000+ simultaneous connections

### 6.3 Rate Limiting
- **General API**: 100 requests/minute
- **Resource Uploads**: 10 requests/minute
- **Feedback Submission**: 5 requests/minute
- **Auth Routes**: 30 requests/minute
- **Graceful Degradation**: Queue overflow is rejected with 429 status

## 7. USER INTERFACE

### 7.1 Design System
- **Color Scheme**: Red (#ff4444) accents on black/white backgrounds
- **Typography**: Geist sans-serif for UI, Geist Mono for technical text
- **Spacing**: 4px unit system (8px, 12px, 16px, 24px, 32px)
- **Radius**: 8px default border radius, 12px for larger elements
- **Shadows**: Subtle shadows on hover for depth

### 7.2 Responsive Design
- **Mobile First**: All components start mobile-optimized
- **Breakpoints**: sm (640px), md (768px), lg (1024px), xl (1280px)
- **Grid Layouts**: 1 column mobile, 2 columns tablet, 3 columns desktop
- **Touch Targets**: Minimum 44px for mobile buttons
- **Sidebar**: Collapsible on desktop, always accessible on mobile

### 7.3 Interactive Features
- **Scroll Effects**: Fade-in animations as page scrolls
- **Hover States**: Card lift, icon scale, color transitions
- **Loading States**: Spinner animations on buttons and pages
- **Theme Toggle**: Smooth light/dark theme transitions
- **Mobile Menu**: Slide-out navigation for mobile users

## 8. API ROUTES

### 8.1 Resources API
```
GET    /api/resources              - List all resources
POST   /api/resources              - Upload new resource
GET    /api/resources/[id]         - Get resource details
PUT    /api/resources/[id]         - Update resource
DELETE /api/resources/[id]         - Delete resource
GET    /api/resources/[id]/download - Download & increment counter
```

### 8.2 Assignments API
```
GET    /api/assignments            - List user assignments
POST   /api/assignments            - Create assignment
PUT    /api/assignments/[id]       - Update assignment
DELETE /api/assignments/[id]       - Delete assignment
```

### 8.3 Lost Items API
```
GET    /api/lost-items             - List all lost items
POST   /api/lost-items             - Post lost item
GET    /api/lost-items/[id]        - Get item details
PUT    /api/lost-items/[id]        - Update item status
POST   /api/claims                 - Submit claim
GET    /api/lost-items/messages    - Get messages
POST   /api/lost-items/messages    - Send message
```

### 8.4 Feedback API
```
GET    /api/feedback               - List feedback (admin only)
POST   /api/feedback               - Submit feedback
PUT    /api/feedback/[id]          - Update feedback (admin)
DELETE /api/feedback/[id]          - Delete feedback (admin)
```

## 9. DEPLOYMENT & INFRASTRUCTURE

### 9.1 Hosting
- **Platform**: Vercel (Next.js optimized)
- **Database**: Supabase (PostgreSQL with backups)
- **Storage**: Supabase Storage (S3-compatible)
- **CDN**: Vercel Edge Network for static assets
- **SSL/TLS**: Automatic HTTPS with Let's Encrypt

### 9.2 Environment Variables Required
```
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
SUPABASE_JWT_SECRET
DATABASE_URL
NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL
```

### 9.3 Monitoring & Logging
- **Error Tracking**: Sentry integration ready
- **Performance Monitoring**: Vercel Analytics
- **Database Logs**: Supabase query logging
- **Auth Logs**: Supabase auth event tracking

## 10. SECURITY COMPLIANCE

### 10.1 Data Protection
- **Encryption in Transit**: TLS 1.3 minimum
- **Encryption at Rest**: AES-256 by Supabase
- **Password Hashing**: Argon2id with strong parameters
- **Session Management**: 24-hour expiration, secure cookies
- **CSRF Protection**: Next.js built-in CSRF prevention

### 10.2 Access Control
- **Authentication**: Email/password via Supabase Auth
- **Authorization**: Role-based (Student, Moderator, Admin)
- **RLS Policies**: Fine-grained row-level security
- **API Authentication**: Bearer token validation
- **Admin Endpoints**: Require 'admin' or 'moderator' role

### 10.3 Data Privacy
- **User Data**: No third-party sharing
- **Data Retention**: User deletion cascades to all records
- **Compliance**: GDPR-ready with user export/deletion
- **Audit Trail**: Admin actions logged in feedback table
- **Content Moderation**: Admin ability to remove inappropriate content

## 11. FUTURE ROADMAP

### Phase 2 (Q2 2024)
- **Email Notifications**: Assignment reminders, resource recommendations
- **Push Notifications**: Mobile app push notifications
- **Advanced Search**: Full-text search with AI recommendations
- **User Analytics**: Personal learning dashboard
- **Resource Recommendations**: ML-based suggestions

### Phase 3 (Q3 2024)
- **Mobile App**: Native iOS/Android apps
- **Messaging System**: Direct peer-to-peer messaging
- **Events Calendar**: Campus event scheduling
- **Grade Tracker**: Course performance tracking
- **Study Groups**: Collaborative study spaces

### Phase 4 (Q4 2024)
- **AI Tutor**: ChatGPT integration for study help
- **Resource Generation**: AI-powered study guide creation
- **Plagiarism Detection**: Content originality checking
- **Video Lectures**: Resource hosting and streaming
- **Integration**: LMS (Canvas, Blackboard) integration

## 12. SUPPORT & MAINTENANCE

### 12.1 Troubleshooting
- **Login Issues**: Check email confirmation, password reset available
- **Upload Failures**: Ensure file <50MB, supported formats (PDF, DOCX, etc.)
- **Slow Performance**: Clear browser cache, check connection
- ** 404 Errors**: Resource may be deleted, try search instead

### 12.2 Reporting Issues
- Use the Feedback & Reports page
- Select appropriate category (bug, feature, report)
- Include screenshot if possible
- Admin will respond within 24 hours

## 13. CONCLUSION

CampusConnect is a production-ready platform that combines powerful features with enterprise-grade performance and security. The system is designed to scale to 10,000+ concurrent users while maintaining sub-200ms response times through intelligent caching and database optimization. All user data is protected with Argon2id encryption, and the platform enforces strict Row Level Security policies at the database level.

The modular architecture allows for easy feature additions and maintenance, while the comprehensive API documentation ensures smooth integration with future systems. The admin dashboard provides visibility and control over the platform, and the feedback system ensures continuous improvement based on user needs.
