-- Optional provenance for the generated fallback in a retained list reply.
-- No extra copy of retained list rows or assistant text.
ALTER TABLE conversation_list_surfaces ADD COLUMN introduction TEXT;
ALTER TABLE conversation_list_surfaces ADD COLUMN fallback_length INTEGER;
ALTER TABLE conversation_list_surfaces ADD COLUMN retained_digest TEXT;
