BEGIN;
CREATE INDEX "users_created_at_id_idx" ON "users" ("created_at", "id");
CREATE INDEX "resumes_user_id_created_at_id_idx" ON "resumes" ("user_id", "created_at", "id");
CREATE INDEX "roadmaps_user_id_generated_at_id_idx" ON "roadmaps" ("user_id", "generated_at", "id");
CREATE INDEX "roadmap_weeks_roadmap_id_week_number_idx" ON "roadmap_weeks" ("roadmap_id", "week_number");
CREATE INDEX "roadmap_goals_week_id_idx" ON "roadmap_goals" ("week_id");
CREATE INDEX "chat_messages_user_id_created_at_id_idx" ON "chat_messages" ("user_id", "created_at", "id");
COMMIT;
