import { Migration } from '@mikro-orm/migrations';

export class Migration20261225120000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table \`password_reset\` add column \`expires_at\` datetime null;`);
  }

}
