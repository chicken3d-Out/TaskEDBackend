import { MigrationInterface, QueryRunner } from 'typeorm';

// Up to 3 photos (links to the uploaded pictures) can be attached to a bug report.
export class BugReportPhotos1795400000000 implements MigrationInterface {
  name = 'BugReportPhotos1795400000000';
  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "bug_reports" ADD COLUMN IF NOT EXISTS "photos" jsonb NOT NULL DEFAULT '[]'`);
  }
  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "bug_reports" DROP COLUMN IF EXISTS "photos"`);
  }
}
