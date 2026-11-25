import { MigrationInterface, QueryRunner } from 'typeorm';

// Two more "already sent" flags so each event can send: 7 AM (all-day), 1 hour before, and at start time.
export class CalendarReminders1795300000000 implements MigrationInterface {
  name = 'CalendarReminders1795300000000';
  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "calendar_events" ADD COLUMN IF NOT EXISTS "reminder_hour_sent" boolean NOT NULL DEFAULT false`);
    await q.query(`ALTER TABLE "calendar_events" ADD COLUMN IF NOT EXISTS "reminder_start_sent" boolean NOT NULL DEFAULT false`);
  }
  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "calendar_events" DROP COLUMN IF EXISTS "reminder_start_sent"`);
    await q.query(`ALTER TABLE "calendar_events" DROP COLUMN IF EXISTS "reminder_hour_sent"`);
  }
}
