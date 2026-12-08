-- ============================================
-- CAMPUSCONNECT - COMPLETE DATABASE SCHEMA
-- ✅ FIXED: Email UNIQUE constraint added
-- ✅ FIXED: Roll number null handling
-- ✅ FIXED: Case-insensitive email indexing
-- ✅ OPTIMIZED: All indexes aligned with cache.ts
-- ============================================

BEGIN;

-- ============================================
-- 1. PROFILES TABLE - User Management
-- ============================================

CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE, -- ✅ ADDED UNIQUE CONSTRAINT
  roll_number TEXT,
  semester INTEGER CHECK (semester >= 1 AND semester <= 8),
  branch TEXT CHECK (branch IN ('CSE', 'ECE', 'EEE', 'ME', 'CE', 'IT', 'AI/ML', 'Data Science')),
  role TEXT DEFAULT 'student' CHECK (role IN ('student', 'admin', 'moderator')),
  profile_picture TEXT,
  reputation_score INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  last_login TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION auth.revoke_staff_action_credential_on_role_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, auth, pg_temp
AS $function$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    DELETE FROM auth.staff_action_credentials WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS revoke_staff_action_credential_on_role_change
  ON public.profiles;
CREATE TRIGGER revoke_staff_action_credential_on_role_change
  AFTER UPDATE OF role ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION auth.revoke_staff_action_credential_on_role_change();

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- RLS Policies
DROP POLICY IF EXISTS "Users can view all profiles" ON profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON profiles;
DROP POLICY IF EXISTS "Users can insert own profile" ON profiles;
DROP POLICY IF EXISTS "Users can delete own profile" ON profiles;

CREATE POLICY "Users can view all profiles" ON profiles FOR SELECT USING (true);
CREATE POLICY "Users can update own profile" ON profiles FOR UPDATE USING (auth.uid() = id);
CREATE POLICY "Users can insert own profile" ON profiles FOR INSERT WITH CHECK (auth.uid() = id);
CREATE POLICY "Users can delete own profile" ON profiles FOR DELETE USING (auth.uid() = id);

-- ✅ OPTIMIZED Indexes
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_email_unique ON profiles(LOWER(email)); -- ✅ Case-insensitive unique
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_roll_number_unique ON profiles(roll_number) WHERE roll_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_role ON profiles(role) WHERE role IN ('admin', 'moderator');
CREATE INDEX IF NOT EXISTS idx_profiles_created_at ON profiles(created_at DESC);

-- ✅ IMPROVED Auto-create profile trigger with error handling
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, name, email, roll_number, semester, branch)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'name', 'User'),
    LOWER(TRIM(NEW.email)), -- ✅ Normalize email to lowercase
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'roll_number'), ''), -- ✅ Convert empty string to NULL
    (NEW.raw_user_meta_data ->> 'semester')::INTEGER,
    NEW.raw_user_meta_data ->> 'branch'
  )
  ON CONFLICT (id) DO UPDATE SET
    last_login = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- ✅ Auto-update timestamp function (shared by all tables)
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_profiles_updated_at ON profiles;
CREATE TRIGGER update_profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- 2. RESOURCES TABLE - Study Materials
-- ============================================

CREATE TABLE IF NOT EXISTS public.resources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL CHECK (category IN ('notes', 'pyq', 'assignment', 'books')),
  subject TEXT NOT NULL,
  semester INTEGER CHECK (semester >= 1 AND semester <= 8),
  branch TEXT CHECK (branch IN ('CSE', 'ECE', 'EEE', 'ME', 'CE', 'IT', 'AI/ML', 'Data Science')),
  file_url TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_size INTEGER,
  file_type TEXT,
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  downloads INTEGER DEFAULT 0,
  views INTEGER DEFAULT 0,
  average_rating DECIMAL(3,2) DEFAULT 0.00,
  rating_count INTEGER DEFAULT 0,
  tags TEXT[],
  verified BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.resource_view_sessions (
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES auth.sessions(id) ON DELETE CASCADE,
  PRIMARY KEY (resource_id, session_id)
);

CREATE INDEX IF NOT EXISTS idx_resource_view_sessions_session_id
  ON public.resource_view_sessions(session_id);

COMMENT ON TABLE public.resource_view_sessions IS
  'Resources counted once per active auth session; rows cascade with the resource or session.';

ALTER TABLE public.resource_view_sessions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.resources ENABLE ROW LEVEL SECURITY;

-- RLS Policies
DROP POLICY IF EXISTS "Authenticated users can view resources" ON resources;
DROP POLICY IF EXISTS "Users can insert own resources" ON resources;
DROP POLICY IF EXISTS "Users can update own resources" ON resources;
DROP POLICY IF EXISTS "Users can delete own resources" ON resources;

CREATE POLICY "Authenticated users can view resources" ON resources FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "Users can insert own resources" ON resources FOR INSERT WITH CHECK (auth.uid() = uploaded_by);
CREATE POLICY "Users can update own resources" ON resources FOR UPDATE USING (auth.uid() = uploaded_by);
CREATE POLICY "Users can delete own resources" ON resources FOR DELETE USING (auth.uid() = uploaded_by);

-- ✅ OPTIMIZED INDEXES (aligned with cache.ts queries)
CREATE INDEX IF NOT EXISTS idx_resources_category ON resources(category);
CREATE INDEX IF NOT EXISTS idx_resources_semester ON resources(semester) WHERE semester IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_resources_branch ON resources(branch) WHERE branch IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_resources_subject ON resources(subject);
CREATE INDEX IF NOT EXISTS idx_resources_uploaded_by ON resources(uploaded_by);
CREATE INDEX IF NOT EXISTS idx_resources_created_at_desc ON resources(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_resources_verified ON resources(verified) WHERE verified = true;

-- ✅ COMPOSITE INDEXES for complex cache queries
CREATE INDEX IF NOT EXISTS idx_resources_category_created ON resources(category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_resources_semester_created ON resources(semester, created_at DESC) WHERE semester IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_resources_branch_created ON resources(branch, created_at DESC) WHERE branch IS NOT NULL;

-- ✅ Full-text search index for title + subject + description
CREATE INDEX IF NOT EXISTS idx_resources_search ON resources USING gin(to_tsvector('english', coalesce(title, '') || ' ' || coalesce(subject, '') || ' ' || coalesce(description, '')));

-- Auto-update timestamp trigger
DROP TRIGGER IF EXISTS update_resources_updated_at ON resources;
CREATE TRIGGER update_resources_updated_at
  BEFORE UPDATE ON resources
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- 3. RATINGS TABLE - Resource Reviews
-- ============================================

CREATE TABLE IF NOT EXISTS public.ratings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(resource_id, user_id)
);

ALTER TABLE public.ratings ENABLE ROW LEVEL SECURITY;

-- RLS Policies
DROP POLICY IF EXISTS "Authenticated users can view ratings" ON ratings;
DROP POLICY IF EXISTS "Users can insert own ratings" ON ratings;
DROP POLICY IF EXISTS "Users can update own ratings" ON ratings;
DROP POLICY IF EXISTS "Users can delete own ratings" ON ratings;

CREATE POLICY "Authenticated users can view ratings" ON ratings FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "Users can insert own ratings" ON ratings FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own ratings" ON ratings FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own ratings" ON ratings FOR DELETE USING (auth.uid() = user_id);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_ratings_resource_id ON ratings(resource_id);
CREATE INDEX IF NOT EXISTS idx_ratings_user_id ON ratings(user_id);

-- ✅ AUTO-UPDATE average_rating trigger
CREATE OR REPLACE FUNCTION update_resource_rating()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE resources
  SET 
    average_rating = (
      SELECT COALESCE(AVG(rating), 0)::DECIMAL(3,2)
      FROM ratings
      WHERE resource_id = COALESCE(NEW.resource_id, OLD.resource_id)
    ),
    rating_count = (
      SELECT COUNT(*)
      FROM ratings
      WHERE resource_id = COALESCE(NEW.resource_id, OLD.resource_id)
    )
  WHERE id = COALESCE(NEW.resource_id, OLD.resource_id);
  
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_rating_trigger ON ratings;
CREATE TRIGGER update_rating_trigger
  AFTER INSERT OR UPDATE OR DELETE ON ratings
  FOR EACH ROW
  EXECUTE FUNCTION update_resource_rating();

DROP TRIGGER IF EXISTS update_ratings_updated_at ON ratings;
CREATE TRIGGER update_ratings_updated_at
  BEFORE UPDATE ON ratings
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- 4. ASSIGNMENTS TABLE - Personal Task Tracking
-- ============================================

CREATE TABLE IF NOT EXISTS public.assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  subject TEXT,
  description TEXT,
  due_date TIMESTAMP WITH TIME ZONE NOT NULL,
  priority TEXT DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'in-progress', 'completed')),
  reminder_sent BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  completed_at TIMESTAMP WITH TIME ZONE
);

ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;

-- RLS Policies
DROP POLICY IF EXISTS "Users can view own assignments" ON assignments;
DROP POLICY IF EXISTS "Users can insert own assignments" ON assignments;
DROP POLICY IF EXISTS "Users can update own assignments" ON assignments;
DROP POLICY IF EXISTS "Users can delete own assignments" ON assignments;

CREATE POLICY "Users can view own assignments" ON assignments FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own assignments" ON assignments FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own assignments" ON assignments FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own assignments" ON assignments FOR DELETE USING (auth.uid() = user_id);

-- ✅ OPTIMIZED INDEXES (aligned with cache queries)
CREATE INDEX IF NOT EXISTS idx_assignments_user_id ON assignments(user_id);
CREATE INDEX IF NOT EXISTS idx_assignments_due_date ON assignments(due_date ASC);
CREATE INDEX IF NOT EXISTS idx_assignments_status ON assignments(status);

-- ✅ COMPOSITE INDEXES for dashboard queries
CREATE INDEX IF NOT EXISTS idx_assignments_user_status ON assignments(user_id, status);
CREATE INDEX IF NOT EXISTS idx_assignments_user_due ON assignments(user_id, due_date ASC);
CREATE INDEX IF NOT EXISTS idx_assignments_user_status_due ON assignments(user_id, status, due_date ASC);

-- ✅ Index for reminder system
CREATE INDEX IF NOT EXISTS idx_assignments_reminders ON assignments(reminder_sent, due_date) WHERE status != 'completed' AND reminder_sent = false;

-- Auto-update timestamp
DROP TRIGGER IF EXISTS update_assignments_updated_at ON assignments;
CREATE TRIGGER update_assignments_updated_at
  BEFORE UPDATE ON assignments
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- 5. FEEDBACK TABLE - Bug Reports & Features
-- ============================================

CREATE TABLE IF NOT EXISTS public.feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('bug', 'feature', 'report', 'other')),
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  priority TEXT DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'critical')),
  status TEXT DEFAULT 'open' CHECK (status IN ('open', 'in-progress', 'resolved', 'closed')),
  resource_id UUID REFERENCES public.resources(id) ON DELETE SET NULL,
  screenshot_url TEXT,
  admin_notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  resolved_at TIMESTAMP WITH TIME ZONE
);

ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;

-- RLS Policies
DROP POLICY IF EXISTS "Users can view own feedback" ON feedback;
DROP POLICY IF EXISTS "Users can insert own feedback" ON feedback;
DROP POLICY IF EXISTS "Users can update own feedback" ON feedback;
DROP POLICY IF EXISTS "Admins can update all feedback" ON feedback;
DROP POLICY IF EXISTS "Admins can delete feedback" ON feedback;

CREATE POLICY "Users can view own feedback" ON feedback FOR SELECT 
  USING (auth.uid() = user_id OR EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'moderator')
  ));

CREATE POLICY "Users can insert own feedback" ON feedback FOR INSERT 
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own feedback" ON feedback FOR UPDATE 
  USING (auth.uid() = user_id);

CREATE POLICY "Admins can update all feedback" ON feedback FOR UPDATE
  USING (EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'moderator')
  ));

CREATE POLICY "Admins can delete feedback" ON feedback FOR DELETE
  USING (EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'moderator')
  ));

-- Indexes
CREATE INDEX IF NOT EXISTS idx_feedback_user_id ON feedback(user_id);
CREATE INDEX IF NOT EXISTS idx_feedback_status ON feedback(status);
CREATE INDEX IF NOT EXISTS idx_feedback_type ON feedback(type);
CREATE INDEX IF NOT EXISTS idx_feedback_created_at ON feedback(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_feedback_resource_id ON feedback(resource_id) WHERE resource_id IS NOT NULL;

-- ✅ Admin dashboard query optimization
CREATE INDEX IF NOT EXISTS idx_feedback_status_created ON feedback(status, created_at DESC);

-- Auto-update timestamp
DROP TRIGGER IF EXISTS update_feedback_updated_at ON feedback;
CREATE TRIGGER update_feedback_updated_at
  BEFORE UPDATE ON feedback
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- 6. LOST_ITEMS TABLE - Lost & Found Posts
-- ============================================

CREATE TABLE IF NOT EXISTS public.lost_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  category VARCHAR(100) NOT NULL,
  location VARCHAR(255) NOT NULL,
  item_image_url TEXT,
  status VARCHAR(50) DEFAULT 'lost' CHECK (status IN ('lost', 'found', 'claimed')),
  date_lost TIMESTAMP WITH TIME ZONE,
  reward_offered VARCHAR(255),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE public.lost_items ENABLE ROW LEVEL SECURITY;

-- RLS Policies
DROP POLICY IF EXISTS "Users can view all lost items" ON lost_items;
DROP POLICY IF EXISTS "Users can insert own lost items" ON lost_items;
DROP POLICY IF EXISTS "Users can update own lost items" ON lost_items;
DROP POLICY IF EXISTS "Users can delete own lost items" ON lost_items;

CREATE POLICY "Users can view all lost items" ON lost_items FOR SELECT USING (true);
CREATE POLICY "Users can insert own lost items" ON lost_items FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own lost items" ON lost_items FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own lost items" ON lost_items FOR DELETE USING (auth.uid() = user_id);

-- ✅ OPTIMIZED INDEXES (aligned with cache queries)
CREATE INDEX IF NOT EXISTS idx_lost_items_status ON lost_items(status);
CREATE INDEX IF NOT EXISTS idx_lost_items_category ON lost_items(category);
CREATE INDEX IF NOT EXISTS idx_lost_items_user_id ON lost_items(user_id);
CREATE INDEX IF NOT EXISTS idx_lost_items_location ON lost_items USING gin(to_tsvector('english', location));
CREATE INDEX IF NOT EXISTS idx_lost_items_created_at_desc ON lost_items(created_at DESC);

-- ✅ COMPOSITE INDEXES for filtered queries
CREATE INDEX IF NOT EXISTS idx_lost_items_status_created ON lost_items(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lost_items_category_created ON lost_items(category, created_at DESC);

-- ✅ Full-text search for title + description
CREATE INDEX IF NOT EXISTS idx_lost_items_search ON lost_items USING gin(to_tsvector('english', title || ' ' || description));

-- Auto-update timestamp
DROP TRIGGER IF EXISTS update_lost_items_updated_at ON lost_items;
CREATE TRIGGER update_lost_items_updated_at
  BEFORE UPDATE ON lost_items
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- 7. CLAIMS TABLE - Lost Item Claims
-- ============================================

CREATE TABLE IF NOT EXISTS public.claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES public.lost_items(id) ON DELETE CASCADE,
  claimer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  claim_status VARCHAR(50) DEFAULT 'pending' CHECK (claim_status IN ('pending', 'approved', 'rejected')),
  claim_description TEXT,
  claimed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  resolved_at TIMESTAMP WITH TIME ZONE,
  conversation_opened_at TIMESTAMP WITH TIME ZONE,
  UNIQUE(item_id, claimer_id) -- ✅ Prevent duplicate claims
);

ALTER TABLE public.claims ENABLE ROW LEVEL SECURITY;

-- RLS Policies
DROP POLICY IF EXISTS "Users can view claims on their items" ON claims;
DROP POLICY IF EXISTS "Users can insert claims" ON claims;
DROP POLICY IF EXISTS "Item owners can update claims" ON claims;

CREATE POLICY "Users can view claims on their items" ON claims FOR SELECT 
  USING (
    EXISTS (
      SELECT 1 FROM lost_items WHERE id = claims.item_id AND user_id = auth.uid()
    )
    OR claims.claimer_id = auth.uid()
  );

CREATE POLICY "Users can insert claims" ON claims FOR INSERT 
  WITH CHECK (auth.uid() = claimer_id);

CREATE POLICY "Item owners can update claims" ON claims FOR UPDATE 
  USING (EXISTS (
    SELECT 1 FROM lost_items WHERE id = claims.item_id AND user_id = auth.uid()
  ));

-- Indexes
CREATE INDEX IF NOT EXISTS idx_claims_item_id ON claims(item_id);
CREATE INDEX IF NOT EXISTS idx_claims_claimer_id ON claims(claimer_id);
CREATE INDEX IF NOT EXISTS idx_claims_status ON claims(claim_status);
CREATE INDEX IF NOT EXISTS idx_claims_claimed_at ON claims(claimed_at DESC);

CREATE OR REPLACE FUNCTION public.resolve_claims_for_winner()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.claim_status = 'approved'
     AND OLD.claim_status IS DISTINCT FROM NEW.claim_status THEN
    UPDATE public.lost_items
    SET status = 'claimed'
    WHERE id = NEW.item_id AND status <> 'claimed';

    UPDATE public.claims
    SET claim_status = 'rejected', resolved_at = NOW()
    WHERE item_id = NEW.item_id
      AND id <> NEW.id
      AND claim_status = 'pending';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS resolve_claims_for_winner_trigger ON public.claims;
CREATE TRIGGER resolve_claims_for_winner_trigger
  AFTER UPDATE OF claim_status ON public.claims
  FOR EACH ROW
  EXECUTE FUNCTION public.resolve_claims_for_winner();

-- ============================================
-- 8. ITEM_MESSAGES TABLE - Lost Item Communication
-- ============================================

CREATE TABLE IF NOT EXISTS public.item_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES public.lost_items(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  receiver_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  message_text TEXT NOT NULL,
  is_read BOOLEAN DEFAULT FALSE,
  sent_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE public.item_messages ENABLE ROW LEVEL SECURITY;

-- RLS Policies
DROP POLICY IF EXISTS "Users can view own messages" ON item_messages;
DROP POLICY IF EXISTS "Users can send messages" ON item_messages;
DROP POLICY IF EXISTS "Receiver can mark message as read" ON item_messages;

CREATE POLICY "Users can view own messages" ON item_messages FOR SELECT 
  USING (auth.uid() = sender_id OR auth.uid() = receiver_id);

CREATE POLICY "Users can send messages" ON item_messages FOR INSERT 
  WITH CHECK (auth.uid() = sender_id);

CREATE POLICY "Receiver can mark message as read" ON item_messages FOR UPDATE 
  USING (auth.uid() = receiver_id) 
  WITH CHECK (auth.uid() = receiver_id);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_item_messages_item_id ON item_messages(item_id);
CREATE INDEX IF NOT EXISTS idx_item_messages_sender_id ON item_messages(sender_id);
CREATE INDEX IF NOT EXISTS idx_item_messages_receiver_id ON item_messages(receiver_id);
CREATE INDEX IF NOT EXISTS idx_item_messages_sent_at_desc ON item_messages(sent_at DESC);

-- ✅ Unread messages query optimization
CREATE INDEX IF NOT EXISTS idx_item_messages_unread ON item_messages(receiver_id, is_read) WHERE is_read = false;

-- ✅ Conversation query optimization
CREATE INDEX IF NOT EXISTS idx_item_messages_conversation ON item_messages(item_id, sent_at ASC);

-- ============================================
-- PERFORMANCE & MAINTENANCE
-- ============================================

-- ✅ Auto-vacuum settings for high-traffic tables
ALTER TABLE resources SET (autovacuum_vacuum_scale_factor = 0.05);
ALTER TABLE assignments SET (autovacuum_vacuum_scale_factor = 0.05);
ALTER TABLE lost_items SET (autovacuum_vacuum_scale_factor = 0.05);

-- ✅ Statistics collection for query planner
ALTER TABLE resources SET (autovacuum_analyze_scale_factor = 0.02);
ALTER TABLE lost_items SET (autovacuum_analyze_scale_factor = 0.02);

-- ✅ Enable parallel query execution for large tables
ALTER TABLE resources SET (parallel_workers = 4);
ALTER TABLE lost_items SET (parallel_workers = 4);

COMMIT;
