-- Lost Items Table
CREATE TABLE IF NOT EXISTS lost_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    category VARCHAR(100) NOT NULL,
    location VARCHAR(255) NOT NULL,
    item_image_url TEXT,
    status ENUM('lost', 'found', 'claimed') DEFAULT 'lost',
    date_lost TIMESTAMP,
    reward_offered VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create index for status and user queries
CREATE INDEX IF NOT EXISTS idx_lost_items_status ON lost_items(status);
CREATE INDEX IF NOT EXISTS idx_lost_items_user ON lost_items(user_id);
CREATE INDEX IF NOT EXISTS idx_lost_items_created ON lost_items(created_at DESC);

-- Claims Table
CREATE TABLE IF NOT EXISTS claims (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id UUID NOT NULL REFERENCES lost_items(id) ON DELETE CASCADE,
    claimer_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    claim_status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
    claim_description TEXT,
    claimed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    resolved_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_claims_item ON claims(item_id);
CREATE INDEX IF NOT EXISTS idx_claims_claimer ON claims(claimer_id);
CREATE INDEX IF NOT EXISTS idx_claims_status ON claims(claim_status);

-- Messages Table for item communication
CREATE TABLE IF NOT EXISTS item_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id UUID NOT NULL REFERENCES lost_items(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    receiver_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    message_text TEXT NOT NULL,
    is_read BOOLEAN DEFAULT FALSE,
    sent_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_item ON item_messages(item_id);
CREATE INDEX IF NOT EXISTS idx_messages_receiver ON item_messages(receiver_id);
CREATE INDEX IF NOT EXISTS idx_messages_sender ON item_messages(sender_id);

-- Enable RLS on lost items
ALTER TABLE lost_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_messages ENABLE ROW LEVEL SECURITY;

-- RLS Policies for lost_items
CREATE POLICY "Users can view all lost items" ON lost_items FOR SELECT USING (true);
CREATE POLICY "Users can insert own lost items" ON lost_items FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own lost items" ON lost_items FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own lost items" ON lost_items FOR DELETE USING (auth.uid() = user_id);

-- RLS Policies for claims
CREATE POLICY "Users can view claims on their items" ON claims FOR SELECT USING (
    EXISTS (SELECT 1 FROM lost_items WHERE id = claims.item_id AND user_id = auth.uid())
    OR claims.claimer_id = auth.uid()
);
CREATE POLICY "Users can insert claims" ON claims FOR INSERT WITH CHECK (auth.uid() = claimer_id);
CREATE POLICY "Item owners can update claims" ON claims FOR UPDATE USING (
    EXISTS (SELECT 1 FROM lost_items WHERE id = claims.item_id AND user_id = auth.uid())
);

-- RLS Policies for messages
CREATE POLICY "Users can view own messages" ON item_messages FOR SELECT USING (
    auth.uid() = sender_id OR auth.uid() = receiver_id
);
CREATE POLICY "Users can send messages" ON item_messages FOR INSERT WITH CHECK (
    auth.uid() = sender_id
);
CREATE POLICY "Receiver can mark message as read" ON item_messages FOR UPDATE USING (
    auth.uid() = receiver_id
) WITH CHECK (auth.uid() = receiver_id);
