package db

import (
	"fmt"

	"gorm.io/gorm"
)

// RunProjectTeamScopeMigration upgrades legacy project/project-member constraints
// so project identity is scoped by (team_id, slug) across related tables.
func RunProjectTeamScopeMigration(db *gorm.DB) error {
	if db == nil {
		return fmt.Errorf("nil db")
	}
	if db.Dialector.Name() != "postgres" {
		return nil
	}

	// Legacy upgrade applies only when the base tables already exist.
	requiredTables := []string{"projects", "project_members", "videos"}
	for _, table := range requiredTables {
		if !db.Migrator().HasTable(table) {
			return nil
		}
	}

	statements := []string{
		`ALTER TABLE project_members ADD COLUMN IF NOT EXISTS team_id char(36);`,
		`UPDATE project_members pm
		 SET team_id = p.team_id
		 FROM projects p
		 WHERE pm.team_id IS NULL
		   AND pm.project_slug = p.slug;`,
		`DO $$
		 BEGIN
		   IF EXISTS (SELECT 1 FROM project_members WHERE team_id IS NULL) THEN
		     RAISE EXCEPTION 'project_members.team_id backfill failed: null values remain';
		   END IF;
		 END
		 $$;`,
		`ALTER TABLE project_members ALTER COLUMN team_id SET NOT NULL;`,
		`DO $$
		 DECLARE r RECORD;
		 BEGIN
		   FOR r IN
		     SELECT c.conname, c.oid
		     FROM pg_constraint c
		     WHERE c.conrelid = 'project_members'::regclass
		       AND c.contype = 'f'
		   LOOP
		     IF pg_get_constraintdef(r.oid) LIKE 'FOREIGN KEY (project_slug)%REFERENCES projects(slug)%' THEN
		       EXECUTE format('ALTER TABLE project_members DROP CONSTRAINT %I', r.conname);
		     END IF;
		   END LOOP;
		 END
		 $$;`,
		`DO $$
		 DECLARE r RECORD;
		 BEGIN
		   FOR r IN
		     SELECT c.conname, c.oid
		     FROM pg_constraint c
		     WHERE c.conrelid = 'videos'::regclass
		       AND c.contype = 'f'
		   LOOP
		     IF pg_get_constraintdef(r.oid) LIKE 'FOREIGN KEY (project_slug)%REFERENCES projects(slug)%' THEN
		       EXECUTE format('ALTER TABLE videos DROP CONSTRAINT %I', r.conname);
		     END IF;
		   END LOOP;
		 END
		 $$;`,
		`DO $$
		 DECLARE legacy_pk text;
		 BEGIN
		   SELECT c.conname INTO legacy_pk
		   FROM pg_constraint c
		   JOIN LATERAL (
		     SELECT array_agg(a.attname::text ORDER BY array_position(c.conkey, a.attnum)) AS cols
		     FROM pg_attribute a
		     WHERE a.attrelid = c.conrelid
		       AND a.attnum = ANY(c.conkey)
		   ) keycols ON true
		   WHERE c.conrelid = 'projects'::regclass
		     AND c.contype = 'p'
		     AND keycols.cols = ARRAY['slug']
		   LIMIT 1;

		   IF legacy_pk IS NOT NULL THEN
		     EXECUTE format('ALTER TABLE projects DROP CONSTRAINT %I', legacy_pk);
		   END IF;
		 END
		 $$;`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_project_team_slug ON projects(team_id, slug);`,
		`DO $$
		 BEGIN
		   IF NOT EXISTS (
		     SELECT 1
		     FROM pg_constraint c
		     JOIN LATERAL (
		       SELECT array_agg(a.attname::text ORDER BY array_position(c.conkey, a.attnum)) AS cols
		       FROM pg_attribute a
		       WHERE a.attrelid = c.conrelid
		         AND a.attnum = ANY(c.conkey)
		     ) keycols ON true
		     WHERE c.conrelid = 'projects'::regclass
		       AND c.contype = 'p'
		       AND keycols.cols = ARRAY['team_id', 'slug']
		   ) THEN
		     ALTER TABLE projects ADD CONSTRAINT projects_pkey PRIMARY KEY (team_id, slug);
		   END IF;
		 END
		 $$;`,
		`DROP INDEX IF EXISTS idx_project_member_slug_user;`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_project_member_team_slug_user ON project_members(team_id, project_slug, user_id);`,
		`DO $$
		 BEGIN
		   IF EXISTS (
		     SELECT 1
		     FROM project_members pm
		     LEFT JOIN projects p
		       ON p.team_id = pm.team_id
		      AND p.slug = pm.project_slug
		     WHERE p.slug IS NULL
		   ) THEN
		     RAISE EXCEPTION 'project_members contains rows without matching (team_id, slug) project';
		   END IF;
		 END
		 $$;`,
		`DO $$
		 BEGIN
		   IF EXISTS (
		     SELECT 1
		     FROM videos v
		     LEFT JOIN projects p
		       ON p.team_id = v.team_id
		      AND p.slug = v.project_slug
		     WHERE p.slug IS NULL
		   ) THEN
		     RAISE EXCEPTION 'videos contains rows without matching (team_id, slug) project';
		   END IF;
		 END
		 $$;`,
		`ALTER TABLE project_members DROP CONSTRAINT IF EXISTS fk_projects_members;`,
		`ALTER TABLE project_members
		   ADD CONSTRAINT fk_projects_members
		   FOREIGN KEY (team_id, project_slug)
		   REFERENCES projects(team_id, slug)
		   ON UPDATE CASCADE
		   ON DELETE CASCADE;`,
		`ALTER TABLE videos DROP CONSTRAINT IF EXISTS fk_projects_videos;`,
		`ALTER TABLE videos
		   ADD CONSTRAINT fk_projects_videos
		   FOREIGN KEY (team_id, project_slug)
		   REFERENCES projects(team_id, slug)
		   ON UPDATE CASCADE
		   ON DELETE CASCADE;`,
	}

	for i, statement := range statements {
		if err := db.Exec(statement).Error; err != nil {
			return fmt.Errorf("project-team-scope migration failed at step %d: %w", i+1, err)
		}
	}

	return nil
}
