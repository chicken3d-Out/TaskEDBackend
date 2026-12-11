import { MigrationInterface, QueryRunner } from 'typeorm';

// Indexes for the columns TaskEd filters and joins on most (Postgres does not index foreign keys by itself).
// Safe to run more than once. They only speed up reads; no data changes.
const INDEXES: [string, string, string][] = [
  ['IDX_perf_notifications_user', 'notifications', '"user_id", "created_at"'],
  ['IDX_perf_tickets_school', 'tickets', '"school_id"'],
  ['IDX_perf_tickets_ao', 'tickets', '"assigned_ao_id"'],
  ['IDX_perf_tickets_requester', 'tickets', '"requester_id"'],
  ['IDX_perf_ticket_updates_ticket', 'ticket_updates', '"ticket_id"'],
  ['IDX_perf_ticket_attachments_ticket', 'ticket_attachments', '"ticket_id"'],
  ['IDX_perf_forum_replies_question', 'forum_replies', '"question_id"'],
  ['IDX_perf_users_school', 'users', '"school_id"'],
  ['IDX_perf_users_status', 'users', '"status"'],
  ['IDX_perf_calendar_events_date', 'calendar_events', '"event_date"'],
];

export class PerformanceIndexes1795500000000 implements MigrationInterface {
  name = 'PerformanceIndexes1795500000000';
  public async up(q: QueryRunner): Promise<void> {
    for (const [name, table, cols] of INDEXES) {
      await q.query(`CREATE INDEX IF NOT EXISTS "${name}" ON "${table}" (${cols})`);
    }
  }
  public async down(q: QueryRunner): Promise<void> {
    for (const [name] of INDEXES) await q.query(`DROP INDEX IF EXISTS "${name}"`);
  }
}
