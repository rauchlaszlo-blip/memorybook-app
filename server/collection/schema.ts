import type {Pool} from 'pg';

/** Additive schema: existing pages, book types and payment tables keep their contracts. */
export async function migrateCollection(pool:Pool){
  const db=await pool.connect();
  try{
    await db.query('BEGIN');await db.query('SELECT pg_advisory_xact_lock(61126,1)');
    await db.query(`CREATE TABLE IF NOT EXISTS collection_schema_migrations(version TEXT PRIMARY KEY,applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
    if(!(await db.query("SELECT 1 FROM collection_schema_migrations WHERE version='20261126-v1'")).rowCount){
      await db.query(`
        CREATE TABLE collection_settings(book_id TEXT PRIMARY KEY REFERENCES books(id),revision INTEGER NOT NULL DEFAULT 0,
          events JSONB NOT NULL DEFAULT '[]',locations JSONB NOT NULL DEFAULT '[]');
        CREATE TABLE collection_groups(page_id TEXT PRIMARY KEY REFERENCES pages(id),book_id TEXT NOT NULL REFERENCES books(id),
          state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN('draft','submitted')),submission_id UUID UNIQUE,commit_key UUID,commit_hash TEXT,
          canvas_json JSONB,guest_data JSONB,event_labels JSONB,location_labels JSONB,author_share_approved BOOLEAN NOT NULL DEFAULT FALSE,
          page_version INTEGER,preview_bytes BYTEA,stored_size INTEGER NOT NULL DEFAULT 0,created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,committed_at TIMESTAMPTZ,
          CHECK((state='submitted')=(submission_id IS NOT NULL)));
        CREATE TABLE collection_files(id UUID PRIMARY KEY,page_id TEXT NOT NULL REFERENCES collection_groups(page_id),book_id TEXT NOT NULL REFERENCES books(id),
          kind TEXT NOT NULL CHECK(kind IN('photo','audio','video')),file_name TEXT NOT NULL,mime_hint TEXT NOT NULL,
          byte_length INTEGER NOT NULL CHECK(byte_length>0),sha256 TEXT NOT NULL CHECK(sha256~'^[0-9a-f]{64}$'),actual_sha256 TEXT,
          state TEXT NOT NULL DEFAULT 'uploading' CHECK(state IN('uploading','processing','ready','failed','removed')),chunk_count INTEGER NOT NULL CHECK(chunk_count>0),
          original_bytes BYTEA,preview_bytes BYTEA,playback_bytes BYTEA,actual_mime TEXT,playback_mime TEXT,width INTEGER,height INTEGER,duration_seconds DOUBLE PRECISION,
          captured_at TEXT,capture_time_source TEXT,error_code TEXT,lease_token UUID,lease_until TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CHECK(original_bytes IS NULL OR octet_length(original_bytes)=byte_length));
        CREATE INDEX collection_files_book_idx ON collection_files(book_id,page_id);
        CREATE TABLE collection_chunks(file_id UUID NOT NULL REFERENCES collection_files(id),chunk_index INTEGER NOT NULL CHECK(chunk_index>=0),
          bytes BYTEA NOT NULL CHECK(octet_length(bytes)>0 AND octet_length(bytes)<=262144),sha256 TEXT NOT NULL,PRIMARY KEY(file_id,chunk_index));
        CREATE FUNCTION collection_preserve_original() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
          IF NEW.id IS DISTINCT FROM OLD.id OR NEW.page_id IS DISTINCT FROM OLD.page_id OR NEW.book_id IS DISTINCT FROM OLD.book_id OR NEW.kind IS DISTINCT FROM OLD.kind
             OR NEW.byte_length IS DISTINCT FROM OLD.byte_length OR NEW.sha256 IS DISTINCT FROM OLD.sha256 OR NEW.file_name IS DISTINCT FROM OLD.file_name OR NEW.mime_hint IS DISTINCT FROM OLD.mime_hint
             OR (OLD.original_bytes IS NOT NULL AND NEW.original_bytes IS DISTINCT FROM OLD.original_bytes) THEN RAISE EXCEPTION 'Collection original is immutable'; END IF;
          RETURN NEW; END $$;
        CREATE TRIGGER collection_original_immutable BEFORE UPDATE ON collection_files FOR EACH ROW EXECUTE FUNCTION collection_preserve_original();
        CREATE FUNCTION collection_preserve_submission() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
          IF OLD.state='submitted' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Collection submission is immutable'; END IF; RETURN NEW; END $$;
        CREATE TRIGGER collection_submission_immutable BEFORE UPDATE ON collection_groups FOR EACH ROW EXECUTE FUNCTION collection_preserve_submission();
        INSERT INTO collection_schema_migrations(version) VALUES('20261126-v1');
      `);
    }
    if(!(await db.query("SELECT 1 FROM collection_schema_migrations WHERE version='20261203-personal-library-v1'")).rowCount){
      await db.query(`
        CREATE TABLE collection_invitation_settings(book_id TEXT PRIMARY KEY REFERENCES books(id),revision INTEGER NOT NULL DEFAULT 0,
          couple_names TEXT NOT NULL DEFAULT '',invitation_text TEXT NOT NULL DEFAULT '',event_date TEXT NOT NULL DEFAULT '',event_location TEXT NOT NULL DEFAULT '');
        CREATE TABLE collection_guests(id UUID PRIMARY KEY,book_id TEXT NOT NULL REFERENCES books(id),display_name TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE CHECK(token_hash~'^[0-9a-f]{64}$'),token_nonce TEXT NOT NULL,create_key UUID NOT NULL,
          revoked_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(book_id,create_key));
        CREATE INDEX collection_guests_book_idx ON collection_guests(book_id,created_at,id);
        CREATE TABLE collection_guest_pages(page_id TEXT PRIMARY KEY REFERENCES pages(id),book_id TEXT NOT NULL REFERENCES books(id),
          guest_id UUID NOT NULL REFERENCES collection_guests(id),invitation_hash TEXT NOT NULL,start_key UUID NOT NULL,invited_name TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(guest_id,start_key));
        CREATE INDEX collection_guest_pages_book_idx ON collection_guest_pages(book_id,guest_id);
        CREATE TABLE collection_book_selections(book_id TEXT NOT NULL REFERENCES books(id),page_id TEXT REFERENCES pages(id),contribution_id TEXT REFERENCES contributions(id),
          element_id TEXT NOT NULL CHECK(element_id~'^[0-9a-f]{64}$'),element_kind TEXT NOT NULL CHECK(element_kind IN('photo','written')),
          source JSONB NOT NULL,selected_for_book BOOLEAN NOT NULL DEFAULT FALSE,updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY(book_id,element_id),CHECK((page_id IS NOT NULL)::int+(contribution_id IS NOT NULL)::int=1));
        INSERT INTO collection_schema_migrations(version) VALUES('20261203-personal-library-v1');
      `);
    }
    if(!(await db.query("SELECT 1 FROM collection_schema_migrations WHERE version='20261203-invitation-design-v1'")).rowCount){
      await db.query(`ALTER TABLE collection_invitation_settings ADD COLUMN design_json JSONB;
        ALTER TABLE collection_invitation_settings ADD CONSTRAINT collection_invitation_design_object
          CHECK(design_json IS NULL OR jsonb_typeof(design_json)='object');
        ALTER TABLE collection_invitation_settings ADD CONSTRAINT collection_invitation_design_size
          CHECK(design_json IS NULL OR octet_length(design_json::text)<=65536);
        INSERT INTO collection_schema_migrations(version) VALUES('20261203-invitation-design-v1');`);
    }
    await db.query('COMMIT');
  }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
}
