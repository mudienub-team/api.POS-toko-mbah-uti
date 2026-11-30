import { disconnectDatabase } from "@/config/database.js";
import { DEV_USERS, seedUsers } from "@/modules/auth/seeds/users.seed.js";

async function main() {
  await seedUsers();
  console.log(
    `Seeded ${DEV_USERS.length} users: ${DEV_USERS.map((u) => u.username).join(", ")}`,
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(disconnectDatabase);
