import { Migration } from '@mikro-orm/migrations';

export class Migration20261225120003 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table "outfit" add column "favorite" boolean not null default false;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "outfit" drop column "favorite";`);
  }
}
