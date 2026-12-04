CREATE TABLE shipsite_contact_messages (
 id TEXT PRIMARY KEY,
 path TEXT NOT NULL,
 payload TEXT NOT NULL,
 created_at TEXT NOT NULL,
 visitor_key TEXT NOT NULL
);
CREATE INDEX contact_visitor_time ON shipsite_contact_messages(visitor_key, created_at);
