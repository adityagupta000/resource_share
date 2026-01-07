-- Performance indexes for 10k concurrent users
CREATE INDEX IF NOT EXISTS idx_lost_items_status ON lost_items(status);
CREATE INDEX IF NOT EXISTS idx_lost_items_category ON lost_items(category);
CREATE INDEX IF NOT EXISTS idx_lost_items_user_id ON lost_items(user_id);
CREATE INDEX IF NOT EXISTS idx_lost_items_location ON lost_items(location);
CREATE INDEX IF NOT EXISTS idx_lost_items_created_at ON lost_items(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_claims_item_id ON claims(item_id);
CREATE INDEX IF NOT EXISTS idx_claims_claimer_id ON claims(claimer_id);
CREATE INDEX IF NOT EXISTS idx_claims_status ON claims(claim_status);
CREATE INDEX IF NOT EXISTS idx_item_messages_item_id ON item_messages(item_id);
CREATE INDEX IF NOT EXISTS idx_item_messages_sent_at ON item_messages(sent_at DESC);

-- Composite indexes for complex queries
CREATE INDEX IF NOT EXISTS idx_lost_items_status_created ON lost_items(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lost_items_category_created ON lost_items(category, created_at DESC);
