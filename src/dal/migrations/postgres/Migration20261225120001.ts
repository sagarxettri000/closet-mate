import { Migration } from '@mikro-orm/migrations';

export class Migration20261225120001 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table "password_reset" add column "expires_at" timestamptz null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "password_reset" drop column "expires_at";`);
  }

}
