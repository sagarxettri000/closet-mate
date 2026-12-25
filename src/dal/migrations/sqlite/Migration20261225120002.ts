import { Migration } from '@mikro-orm/migrations';

export class Migration20261225120002 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table \`outfit\` add column \`favorite\` integer not null default false;`,
    );
  }
}
