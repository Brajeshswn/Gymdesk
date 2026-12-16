// Create the first Super Admin: npm run admin:create -- you@company.com "Your Name" "a-long-password"
import bcrypt from "bcryptjs";
import { db, schema } from "../src/db";

const [email, name, password] = process.argv.slice(2);
if (!email || !name || !password || password.length < 10) {
  console.error('Usage: npm run admin:create -- email "Name" "password of 10+ characters"');
  process.exit(1);
}
await db.insert(schema.platformAdmins).values({ email: email.toLowerCase(), name, passwordHash: await bcrypt.hash(password, 11) })
  .onConflictDoUpdate({ target: schema.platformAdmins.email, set: { name, passwordHash: await bcrypt.hash(password, 11), active: true } });
console.log(`Super Admin ready: ${email}. Log in at /admin/login`);
process.exit(0);
